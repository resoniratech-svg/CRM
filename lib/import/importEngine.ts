// ==============================================================================
// Resonira CRM: Robust Multi-Sheet Excel & CSV Import Engine
// Parses files, detects header offsets, maps synonyms, validates E.164, and batches
// ==============================================================================

import * as XLSX from 'xlsx';
import { autoMapHeaders, TargetColumnKey, TARGET_COLUMNS } from './columnSynonyms';
import { cleanPhoneNumber, CleanedPhoneResult } from './phoneCleaner';
import { supabase } from '@/lib/supabase/client';
import { Customer } from '@/lib/supabase/types';

export interface ParsedSheetInfo {
  sheetName: string;
  rowCount: number;
  headers: string[];
  headerRowIndex: number;
  previewRows: Record<string, any>[];
}

export interface ValidatedImportRow {
  rowIndex: number;
  raw: Record<string, any>;
  name: string;
  businessName: string;
  mobile: string;
  secondaryMobile?: string | null;
  email: string;
  city: string;
  source: string;
  status: 'New' | 'Contacted' | 'Interested' | 'Follow-up' | 'Converted' | 'Lost';
  lead?: string;
  contactedDate?: string;
  notes: string;
  isValid: boolean;
  errors: string[];
  warnings: string[];
  isDuplicate: boolean;
}

export interface ImportBatchResult {
  batchId: string;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: { row: number; error: string }[];
}

/**
 * Reads an Excel file buffer or ArrayBuffer and returns sheets info with detected headers.
 */
export function inspectWorkbook(data: ArrayBuffer | Uint8Array): {
  sheetNames: string[];
  sheets: Record<string, ParsedSheetInfo>;
} {
  const workbook = XLSX.read(data, { type: 'array' });
  const sheets: Record<string, ParsedSheetInfo> = {};

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;

    // Convert sheet to array of arrays to find header row
    const rawMatrix: any[][] = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });

    if (rawMatrix.length === 0) {
      sheets[name] = {
        sheetName: name,
        rowCount: 0,
        headers: [],
        headerRowIndex: 0,
        previewRows: [],
      };
      continue;
    }

    // Auto-detect header row: find first row that contains at least 2 non-empty string cells
    let headerRowIndex = 0;
    for (let i = 0; i < Math.min(10, rawMatrix.length); i++) {
      const row = rawMatrix[i];
      const textCells = row.filter((c) => typeof c === 'string' && c.trim().length > 0);
      if (textCells.length >= 2) {
        headerRowIndex = i;
        break;
      }
    }

    const headers = (rawMatrix[headerRowIndex] || []).map((h) => String(h || '').trim()).filter(Boolean);

    // Get preview rows (first 20 rows after header)
    const jsonRows: Record<string, any>[] = XLSX.utils.sheet_to_json(sheet, {
      range: headerRowIndex,
      defval: '',
    });

    sheets[name] = {
      sheetName: name,
      rowCount: jsonRows.length,
      headers,
      headerRowIndex,
      previewRows: jsonRows.slice(0, 20),
    };
  }

  return {
    sheetNames: workbook.SheetNames,
    sheets,
  };
}

/**
 * Validates full sheet rows against column mappings and existing phone numbers.
 */
export function validateSheetRows(
  rows: Record<string, any>[],
  columnMapping: Record<string, TargetColumnKey | null>,
  existingPhoneNumbers: Set<string> = new Set()
): {
  validatedRows: ValidatedImportRow[];
  totalValid: number;
  totalErrors: number;
  totalDuplicates: number;
} {
  const validatedRows: ValidatedImportRow[] = [];
  const seenInFile = new Set<string>();
  let totalValid = 0;
  let totalErrors = 0;
  let totalDuplicates = 0;

  // Invert mapping for quick lookup: targetKey -> raw header
  const targetToRaw: Partial<Record<TargetColumnKey, string>> = {};
  for (const [raw, target] of Object.entries(columnMapping)) {
    if (target) {
      targetToRaw[target] = raw;
    }
  }

  rows.forEach((row, index) => {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Extract mapped fields
    const rawName = targetToRaw.name ? row[targetToRaw.name] : '';
    const rawMobile = targetToRaw.mobile ? row[targetToRaw.mobile] : '';
    const rawBusiness = targetToRaw.business_name ? row[targetToRaw.business_name] : '';
    const rawEmail = targetToRaw.email ? row[targetToRaw.email] : '';
    const rawCity = targetToRaw.city ? row[targetToRaw.city] : '';
    const rawSource = targetToRaw.source ? row[targetToRaw.source] : '';
    const rawStatus = targetToRaw.status ? row[targetToRaw.status] : '';
    const rawNotes = targetToRaw.notes ? row[targetToRaw.notes] : '';
    const rawLead = targetToRaw.lead ? row[targetToRaw.lead] : '';
    const rawContactedDate = targetToRaw.contacted_date ? row[targetToRaw.contacted_date] : '';

    let name = String(rawName || '').trim();
    const businessName = String(rawBusiness || '').trim();
    const email = String(rawEmail || '').trim().toLowerCase();
    const city = String(rawCity || 'General').trim();
    const source = String(rawSource || 'Excel Import').trim();
    const lead = String(rawLead || '').trim();
    const contactedDate = String(rawContactedDate || '').trim();

    // Validate / Fallback Name
    if (!name) {
      if (businessName) {
        name = businessName;
      } else if (rawMobile) {
        name = `Lead ${String(rawMobile).trim()}`;
      } else {
        errors.push('Missing customer name and phone');
      }
    }

    // Clean and validate Phone
    const phoneRes = cleanPhoneNumber(rawMobile);
    let mobile = phoneRes.primaryPhone;
    let isDuplicate = false;

    if (!phoneRes.isValid) {
      errors.push(phoneRes.error || 'Invalid phone number format');
    } else {
      // Check duplicate
      if (existingPhoneNumbers.has(mobile)) {
        isDuplicate = true;
        totalDuplicates++;
        warnings.push(`Duplicate: already exists in CRM database (${mobile})`);
      } else if (seenInFile.has(mobile)) {
        isDuplicate = true;
        totalDuplicates++;
        warnings.push(`Duplicate: repeated inside this import file (${mobile})`);
      } else {
        seenInFile.add(mobile);
      }
    }

    // Validate email format if provided
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      warnings.push(`Malformed email format: ${email}`);
    }

    // Smart Status Normalization for telecaller dispositions
    let status: ValidatedImportRow['status'] = 'New';
    const rawStatusLower = String(rawStatus || '').trim().toLowerCase();
    const rawLeadLower = lead.toLowerCase();

    if (
      rawStatusLower.includes('not interested') ||
      rawStatusLower === 'ni' ||
      rawStatusLower === 'nr' ||
      rawStatusLower === 'na' ||
      rawStatusLower.includes('no requirement') ||
      rawStatusLower.includes('not required') ||
      rawStatusLower.includes('no business') ||
      rawStatusLower.includes('business closed') ||
      rawStatusLower.includes('invalid') ||
      rawLeadLower === 'cold'
    ) {
      status = 'Lost';
    } else if (
      rawStatusLower.includes('intrested') ||
      rawStatusLower.includes('interested') ||
      rawStatusLower.includes('need website') ||
      rawStatusLower.includes('want billing') ||
      rawStatusLower.includes('want details') ||
      rawStatusLower.includes('visited ofc') ||
      rawStatusLower.includes('digital guru') ||
      rawLeadLower === 'hot'
    ) {
      status = 'Interested';
    } else if (
      rawStatusLower.includes('follow') ||
      rawStatusLower.includes('call back') ||
      rawStatusLower.includes('cl chestha') ||
      rawLeadLower.includes('follow') ||
      rawLeadLower.includes('warm')
    ) {
      status = 'Follow-up';
    } else if (
      rawStatusLower.includes('busy') ||
      rawStatusLower.includes('answering') ||
      rawStatusLower.includes('contacted') ||
      rawStatusLower.includes('called')
    ) {
      status = 'Contacted';
    } else if (rawStatusLower.includes('converted') || rawStatusLower.includes('selected')) {
      status = 'Converted';
    }

    // Assemble rich notes combining remarks, lead info, and status notes
    let notes = String(rawNotes || '').trim();
    const extraParts: string[] = [];
    if (rawStatus && !['new', 'contacted', 'interested', 'follow-up', 'converted', 'lost'].includes(rawStatusLower)) {
      extraParts.push(`Status: ${rawStatus}`);
    }
    if (lead) {
      extraParts.push(`Lead: ${lead}`);
    }
    if (contactedDate) {
      extraParts.push(`Contacted: ${contactedDate}`);
    }
    if (extraParts.length > 0) {
      notes = notes ? `${notes} | ${extraParts.join(' | ')}` : extraParts.join(' | ');
    }

    const isValid = errors.length === 0;
    if (isValid) {
      totalValid++;
    } else {
      totalErrors++;
    }

    validatedRows.push({
      rowIndex: index + 1,
      raw: row,
      name,
      businessName,
      mobile,
      secondaryMobile: phoneRes.secondaryPhone,
      email,
      city,
      source,
      status,
      lead,
      contactedDate,
      notes,
      isValid,
      errors,
      warnings,
      isDuplicate,
    });
  });

  return {
    validatedRows,
    totalValid,
    totalErrors,
    totalDuplicates,
  };
}

/**
 * Commits valid import rows in chunks of 500 into Supabase or local storage.
 */
export async function executeChunkedImport(
  validatedRows: ValidatedImportRow[],
  assignedAgentId: string | null,
  fileName: string,
  onProgress?: (progress: { current: number; total: number; percent: number }) => void
): Promise<ImportBatchResult> {
  const validRows = validatedRows.filter((r) => r.isValid);
  const total = validRows.length;
  const batchId = `batch_${Date.now()}`;
  const CHUNK_SIZE = 500;

  let importedCount = 0;
  let skippedCount = validatedRows.length - validRows.length;
  const errors: { row: number; error: string }[] = [];
  let batchRowCreated = false;

  // Register import batch in DB if Supabase is connected
  try {
    const { error: batchErr } = await (supabase.from('import_batches') as any).insert({
      id: batchId,
      file_name: fileName,
      total_rows: validatedRows.length,
      imported_count: 0,
      skipped_count: skippedCount,
      failed_count: 0,
      status: 'processing',
    });
    if (!batchErr) {
      batchRowCreated = true;
    }
  } catch (err) {
    console.warn('Could not register batch row in import_batches table', err);
  }

  for (let i = 0; i < total; i += CHUNK_SIZE) {
    const chunk = validRows.slice(i, i + CHUNK_SIZE);
    const dbPayload = chunk.map((r) => ({
      name: r.name,
      type_of_business: r.businessName || null,
      business_name: r.businessName || null,
      contact_no: r.mobile,
      primary_phone: r.mobile,
      secondary_phone: r.secondaryMobile || null,
      email: r.email || null,
      city: r.city || 'General',
      source: r.source || 'Excel Import',
      status: r.status,
      assigned_agent_id: null,
      import_batch_id: batchRowCreated ? batchId : null,
      lead: r.lead || (r.status === 'Interested' ? 'Hot' : r.status === 'Follow-up' ? 'Warm' : 'Cold'),
      lead_temperature: r.lead === 'Cold' ? 'Cold' : r.lead === 'Hot' ? 'Hot' : 'Warm',
      contacted_date: r.contactedDate || null,
      remarks: r.notes || null,
      tags: ['imported'],
    }));

    try {
      let { error } = await (supabase.from('customers') as any).insert(dbPayload);
      if (error && (error.message?.includes('foreign key') || error.code === '23503')) {
        // Fallback: strip batch id if foreign key error occurs
        const fallbackPayload = dbPayload.map(({ import_batch_id, assigned_agent_id, ...rest }) => ({
          ...rest,
          import_batch_id: null,
          assigned_agent_id: null,
        }));
        const retryRes = await (supabase.from('customers') as any).insert(fallbackPayload);
        error = retryRes.error;
      }
      if (error) {
        throw error;
      }
      importedCount += chunk.length;
    } catch (err: any) {
      console.error(`Error importing chunk ${i / CHUNK_SIZE + 1}:`, err);
      chunk.forEach((c) => {
        errors.push({ row: c.rowIndex, error: err.message || 'Chunk insertion failed' });
      });
    }

    if (onProgress) {
      const current = Math.min(i + CHUNK_SIZE, total);
      onProgress({
        current,
        total,
        percent: Math.round((current / total) * 100),
      });
    }
  }

  // Update import batch record
  if (batchRowCreated) {
    try {
      await (supabase.from('import_batches') as any)
        .update({
          imported_count: importedCount,
          failed_count: skippedCount + errors.length,
          status: errors.length === 0 ? 'completed' : 'partially_failed',
        })
        .eq('id', batchId);
    } catch (err) {
      console.warn('Could not update batch status', err);
    }
  }

  return {
    batchId,
    totalRows: validatedRows.length,
    importedCount,
    skippedCount,
    errorCount: errors.length,
    errors,
  };
}

/**
 * Rolls back an import batch by deleting all customers tagged with import_batch_id.
 */
export async function rollbackImportBatch(batchId: string): Promise<{ success: boolean; deletedCount?: number }> {
  try {
    const { count, error } = await (supabase.from('customers') as any)
      .delete({ count: 'exact' })
      .eq('import_batch_id', batchId);

    if (error) throw error;

    await (supabase.from('import_batches') as any)
      .update({ status: 'rolled_back' })
      .eq('id', batchId);

    return { success: true, deletedCount: count || 0 };
  } catch (err: any) {
    console.error('Error rolling back import batch:', err);
    return { success: false };
  }
}
