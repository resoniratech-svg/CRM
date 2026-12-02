// ==============================================================================
// Resonira CRM: Robust Multi-Sheet Excel & CSV Import Engine
// Parses files, detects header offsets, maps synonyms, validates E.164,
// prevents exact/empty-detail duplicates while allowing multi-business records,
// and batches inserts into Supabase.
// ==============================================================================

import * as XLSX from 'xlsx';
import { autoMapHeaders, TargetColumnKey } from './columnSynonyms';
import { cleanPhoneNumber } from './phoneCleaner';
import { supabase, isConfigured } from '@/lib/supabase/client';
import { Customer } from '@/lib/supabase/types';
import { MOCK_CUSTOMERS } from '@/lib/supabase/mock-data';

export interface ParsedSheetInfo {
  sheetName: string;
  rowCount: number;
  headers: string[];
  headerRowIndex: number;
  previewRows: Record<string, any>[];
  rows: Record<string, any>[];
}

export interface ExistingCustomerRecord {
  id?: string;
  name?: string | null;
  type_of_business?: string | null;
  business_name?: string | null;
  contact_no?: string | null;
  primary_phone?: string | null;
  secondary_phone?: string | null;
  contacted_date?: string | null;
  status?: string | null;
  lead?: string | null;
  lead_temperature?: string | null;
  remarks?: string | null;
  email?: string | null;
  city?: string | null;
  source?: string | null;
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
  duplicateReason?: 'exact' | 'name_phone_empty_fields' | 'legacy_phone_set';
}

export interface ImportBatchResult {
  batchId: string;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  duplicateCount: number;
  invalidCount: number;
  errorCount: number;
  errors: { row: number; error: string }[];
}

function normText(v: unknown): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normPhone(v: unknown): string {
  const cleaned = cleanPhoneNumber(v);
  if (cleaned.primaryPhone) return cleaned.primaryPhone;
  return normText(v);
}

/**
 * Decodes base64 string into Uint8Array without relying solely on Node Buffer.
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  throw new Error('Base64 decoder unavailable in this runtime');
}

/**
 * Reads an Excel/CSV file ArrayBuffer or Uint8Array and returns sheet metadata + rows.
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
        rows: [],
      };
      continue;
    }

    let headerRowIndex = 0;
    for (let i = 0; i < Math.min(10, rawMatrix.length); i++) {
      const row = rawMatrix[i];
      const textCells = row.filter((c) => typeof c === 'string' && c.trim().length > 0);
      if (textCells.length >= 2) {
        headerRowIndex = i;
        break;
      }
    }

    const headers = (rawMatrix[headerRowIndex] || [])
      .map((h) => String(h || '').trim())
      .filter(Boolean);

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
      rows: jsonRows,
    };
  }

  return {
    sheetNames: workbook.SheetNames,
    sheets,
  };
}

/**
 * Fetches all existing customers (paginated cleanly past 1,000 rows) for smart duplicate checks.
 */
export async function fetchExistingCustomersForDedup(): Promise<ExistingCustomerRecord[]> {
  if (!isConfigured) {
    return MOCK_CUSTOMERS as ExistingCustomerRecord[];
  }

  const all: ExistingCustomerRecord[] = [];
  const PAGE_SIZE = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('customers')
      .select(
        'id,name,type_of_business,business_name,contact_no,primary_phone,secondary_phone,contacted_date,status,lead,lead_temperature,remarks,email,city,source'
      )
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      console.warn('Could not load existing customers for duplicate detection:', error.message);
      break;
    }

    const batch = (data || []) as ExistingCustomerRecord[];
    all.push(...batch);

    if (batch.length < PAGE_SIZE) {
      break;
    }
    from += PAGE_SIZE;
  }

  return all;
}

interface NormalizedRowForCompare {
  nameNorm: string;
  phoneNorm: string;
  bizNorm: string;
  dateNorm: string;
  rawStatusNorm: string;
  resolvedStatusNorm: string;
  rawLeadNorm: string;
  defaultLeadNorm: string;
  rawNotesNorm: string;
  resolvedNotesNorm: string;
  emailNorm: string;
  rawCityNorm: string;
  secPhoneNorm: string;
  hasRemainingFields: boolean;
}

function isExactMatchWithExisting(
  cand: NormalizedRowForCompare,
  ex: ExistingCustomerRecord
): boolean {
  const exName = normText(ex.name);
  const exPhone = normPhone(ex.contact_no || ex.primary_phone);
  if (exName !== cand.nameNorm || exPhone !== cand.phoneNorm) {
    return false;
  }

  const exBiz = normText(ex.type_of_business || ex.business_name);
  if (exBiz !== cand.bizNorm) return false;

  const exDate = normText(ex.contacted_date);
  if (exDate !== cand.dateNorm) return false;

  const exStatus = normText(ex.status || 'New');
  if (exStatus !== cand.resolvedStatusNorm) return false;

  const exLead = normText(ex.lead || ex.lead_temperature);
  const leadMatches = cand.rawLeadNorm
    ? exLead === cand.rawLeadNorm
    : exLead === '' || exLead === cand.defaultLeadNorm;
  if (!leadMatches) return false;

  const exRemarks = normText(ex.remarks);
  const remarksMatch =
    cand.rawNotesNorm === exRemarks || cand.resolvedNotesNorm === exRemarks;
  if (!remarksMatch) return false;

  const exEmail = normText(ex.email);
  if (exEmail !== cand.emailNorm) return false;

  const exCity = normText(ex.city || 'General');
  const cityMatches = cand.rawCityNorm
    ? exCity === cand.rawCityNorm
    : exCity === '' || exCity === 'general';
  if (!cityMatches) return false;

  const exSecPhone = normPhone(ex.secondary_phone);
  if (exSecPhone !== cand.secPhoneNorm) return false;

  return true;
}

/**
 * Validates sheet rows against column mappings and existing CRM records.
 * Duplicate Rules:
 * 1. Exact duplicate across all columns (in DB or earlier in file) -> DO NOT IMPORT.
 * 2. Same Name + Mobile with NO remaining fields filled when an existing row exists -> DO NOT IMPORT.
 * 3. Same Name / Phone (or 2-3 columns) with DIFFERENT non-empty remaining columns (e.g. another business) -> ALLOW IMPORT.
 */
export function validateSheetRows(
  rows: Record<string, any>[],
  columnMapping: Record<string, TargetColumnKey | null>,
  existingCustomersOrPhones: ExistingCustomerRecord[] | Set<string> = []
): {
  validatedRows: ValidatedImportRow[];
  totalValid: number;
  totalErrors: number;
  totalDuplicates: number;
} {
  const validatedRows: ValidatedImportRow[] = [];
  let totalValid = 0;
  let totalErrors = 0;
  let totalDuplicates = 0;

  const isLegacyPhoneSet = existingCustomersOrPhones instanceof Set;
  const legacyPhones = isLegacyPhoneSet ? existingCustomersOrPhones : null;
  const legacySeenInFile = new Set<string>();

  // Index existing DB records + accepted file rows by name+phone for O(1) bucket checks
  const recordsByNamePhone = new Map<string, ExistingCustomerRecord[]>();
  const addToIndex = (rec: ExistingCustomerRecord) => {
    const key = `${normText(rec.name)}||${normPhone(rec.contact_no || rec.primary_phone)}`;
    const bucket = recordsByNamePhone.get(key) || [];
    bucket.push(rec);
    recordsByNamePhone.set(key, bucket);
  };

  if (!isLegacyPhoneSet) {
    for (const ex of existingCustomersOrPhones) {
      addToIndex(ex);
    }
  }

  // Invert mapping: targetKey -> raw header
  const targetToRaw: Partial<Record<TargetColumnKey, string>> = {};
  for (const [raw, target] of Object.entries(columnMapping)) {
    if (target) {
      targetToRaw[target] = raw;
    }
  }

  rows.forEach((row, index) => {
    const errors: string[] = [];
    const warnings: string[] = [];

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
    const rawCityTrimmed = String(rawCity || '').trim();
    const city = rawCityTrimmed || 'General';
    const source = String(rawSource || 'Excel Import').trim();
    const lead = String(rawLead || '').trim();
    const contactedDate = String(rawContactedDate || '').trim();
    const rawStatusTrimmed = String(rawStatus || '').trim();
    const rawNotesTrimmed = String(rawNotes || '').trim();

    if (!name) {
      if (businessName) {
        name = businessName;
      } else if (rawMobile) {
        name = `Lead ${String(rawMobile).trim()}`;
      } else {
        errors.push('Missing customer name and phone');
      }
    }

    const phoneRes = cleanPhoneNumber(rawMobile);
    const mobile = phoneRes.primaryPhone;

    if (!phoneRes.isValid) {
      errors.push(phoneRes.error || 'Invalid phone number format');
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      warnings.push(`Malformed email format: ${email}`);
    }

    // Smart Status Normalization
    let status: ValidatedImportRow['status'] = 'New';
    const rawStatusLower = rawStatusTrimmed.toLowerCase();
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

    // Assemble notes
    let notes = rawNotesTrimmed;
    const extraParts: string[] = [];
    if (
      rawStatusTrimmed &&
      !['new', 'contacted', 'interested', 'follow-up', 'converted', 'lost'].includes(rawStatusLower)
    ) {
      extraParts.push(`Status: ${rawStatusTrimmed}`);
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

    const defaultLeadValue =
      lead || (status === 'Interested' ? 'Hot' : status === 'Follow-up' ? 'Warm' : 'Cold');

    const normCand: NormalizedRowForCompare = {
      nameNorm: normText(name),
      phoneNorm: normPhone(mobile),
      bizNorm: normText(businessName),
      dateNorm: normText(contactedDate),
      rawStatusNorm: rawStatusLower,
      resolvedStatusNorm: normText(status),
      rawLeadNorm: rawLeadLower,
      defaultLeadNorm: normText(defaultLeadValue),
      rawNotesNorm: normText(rawNotesTrimmed),
      resolvedNotesNorm: normText(notes),
      emailNorm: normText(email),
      rawCityNorm: normText(rawCityTrimmed),
      secPhoneNorm: normPhone(phoneRes.secondaryPhone),
      hasRemainingFields: Boolean(
        normText(businessName) ||
          normText(contactedDate) ||
          rawStatusLower ||
          rawLeadLower ||
          normText(rawNotesTrimmed) ||
          normText(email) ||
          normText(rawCityTrimmed) ||
          normPhone(phoneRes.secondaryPhone)
      ),
    };

    let isDuplicate = false;
    let duplicateReason: ValidatedImportRow['duplicateReason'];

    const isValid = errors.length === 0;

    if (isValid) {
      if (isLegacyPhoneSet && legacyPhones) {
        if (legacyPhones.has(mobile) || legacySeenInFile.has(mobile)) {
          isDuplicate = true;
          duplicateReason = 'legacy_phone_set';
          warnings.push(`Duplicate phone detected (${mobile}) — skipped`);
        } else {
          legacySeenInFile.add(mobile);
        }
      } else {
        const key = `${normCand.nameNorm}||${normCand.phoneNorm}`;
        const candidates = recordsByNamePhone.get(key) || [];

        if (candidates.length > 0) {
          const exactHit = candidates.some((ex) => isExactMatchWithExisting(normCand, ex));
          if (exactHit) {
            isDuplicate = true;
            duplicateReason = 'exact';
            warnings.push(
              `Skipped: exact duplicate row already exists for ${name} (${mobile})`
            );
          } else if (!normCand.hasRemainingFields) {
            isDuplicate = true;
            duplicateReason = 'name_phone_empty_fields';
            warnings.push(
              `Skipped: ${name} (${mobile}) already exists and remaining fields are empty`
            );
          } else {
            warnings.push(
              `Same name/mobile with new business details — will import`
            );
          }
        }

        if (!isDuplicate) {
          addToIndex({
            name,
            type_of_business: businessName || null,
            business_name: businessName || null,
            contact_no: mobile,
            primary_phone: mobile,
            secondary_phone: phoneRes.secondaryPhone || null,
            contacted_date: contactedDate || null,
            status,
            lead: defaultLeadValue,
            lead_temperature: defaultLeadValue,
            remarks: notes || null,
            email: email || null,
            city,
            source,
          });
        }
      }
    }

    if (!isValid) {
      totalErrors++;
    } else if (isDuplicate) {
      totalDuplicates++;
    } else {
      totalValid++;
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
      duplicateReason,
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
 * Commits only valid, non-duplicate rows in chunks of 500 into Supabase.
 */
export async function executeChunkedImport(
  validatedRows: ValidatedImportRow[],
  assignedAgentId: string | null,
  fileName: string,
  onProgress?: (progress: { current: number; total: number; percent: number }) => void
): Promise<ImportBatchResult> {
  const validRows = validatedRows.filter((r) => r.isValid && !r.isDuplicate);
  const duplicateCount = validatedRows.filter((r) => r.isValid && r.isDuplicate).length;
  const invalidCount = validatedRows.filter((r) => !r.isValid).length;
  const total = validRows.length;
  const batchId = `batch_${Date.now()}`;
  const CHUNK_SIZE = 500;

  let importedCount = 0;
  const skippedCount = duplicateCount + invalidCount;
  const errors: { row: number; error: string }[] = [];
  let batchRowCreated = false;

  try {
    let batchRes = await (supabase.from('import_batches') as any).insert({
      id: batchId,
      uploaded_by: assignedAgentId || null,
      file_name: fileName,
      total_rows: validatedRows.length,
      imported_count: 0,
      skipped_count: skippedCount,
      failed_count: invalidCount,
      status: 'processing',
    });
    if (batchRes.error && batchRes.error.message?.includes('foreign key')) {
      batchRes = await (supabase.from('import_batches') as any).insert({
        id: batchId,
        uploaded_by: null,
        file_name: fileName,
        total_rows: validatedRows.length,
        imported_count: 0,
        skipped_count: skippedCount,
        failed_count: invalidCount,
        status: 'processing',
      });
    }
    if (!batchRes.error) {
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
        percent: total > 0 ? Math.round((current / total) * 100) : 100,
      });
    }
  }

  if (batchRowCreated) {
    try {
      await (supabase.from('import_batches') as any)
        .update({
          imported_count: importedCount,
          skipped_count: skippedCount,
          failed_count: invalidCount + errors.length,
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
    duplicateCount,
    invalidCount,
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

export { autoMapHeaders };
