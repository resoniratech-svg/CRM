// ==============================================================================
// Resonira CRM: Enterprise Lead Import & Fuzzy Mapping Station
// Desktop-optimized bulk Excel/CSV ingestion with preview, validation & rollback
// ==============================================================================

import React, { useState, useRef } from 'react';
import { View, Text, ScrollView, Pressable, Platform } from 'react-native';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RotateCcw,
  ArrowRight,
  Database,
  Filter,
  Layers,
  Sparkles,
} from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/components/ui/Toast';
import {
  inspectWorkbook,
  validateSheetRows,
  executeChunkedImport,
  rollbackImportBatch,
  fetchExistingCustomersForDedup,
  ParsedSheetInfo,
  ValidatedImportRow,
} from '@/lib/import/importEngine';
import {
  autoMapHeaders,
  TARGET_COLUMNS,
  TargetColumnKey,
} from '@/lib/import/columnSynonyms';
import {
  readWebFileBytes,
  pickNativeSpreadsheetFile,
} from '@/lib/import/pickSpreadsheet';

export default function ImportScreen() {
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const fileInputRef = useRef<any>(null);

  // Workflow states: 'upload' | 'mapping' | 'preview' | 'importing' | 'complete'
  const [step, setStep] = useState<'upload' | 'mapping' | 'preview' | 'importing' | 'complete'>('upload');

  const [fileName, setFileName] = useState<string>('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState<string>('');
  const [sheetData, setSheetData] = useState<Record<string, ParsedSheetInfo>>({});
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);

  // Mapping state: rawHeader -> targetKey
  const [columnMapping, setColumnMapping] = useState<Record<string, TargetColumnKey | null>>({});
  const [editingHeaderNative, setEditingHeaderNative] = useState<string | null>(null);

  // Validation results
  const [validationData, setValidationData] = useState<{
    validatedRows: ValidatedImportRow[];
    totalValid: number;
    totalErrors: number;
    totalDuplicates: number;
  }>({ validatedRows: [], totalValid: 0, totalErrors: 0, totalDuplicates: 0 });

  // Import execution
  const [progress, setProgress] = useState<{ current: number; total: number; percent: number }>({
    current: 0,
    total: 0,
    percent: 0,
  });
  const [importResult, setImportResult] = useState<any>(null);

  // Batch history (for rollback)
  const [recentBatches, setRecentBatches] = useState([
    {
      id: 'batch_demo_01',
      file_name: 'Q3_North_India_B2B_Leads.xlsx',
      imported_rows: 154,
      failed_rows: 3,
      created_at: new Date(Date.now() - 86400000).toLocaleString(),
      status: 'completed',
    },
  ]);

  const processLoadedBytes = (name: string, bytes: Uint8Array) => {
    setFileName(name);
    const inspected = inspectWorkbook(bytes);
    if (!inspected.sheetNames.length) {
      throw new Error('No readable worksheet found in this file.');
    }
    setSheetNames(inspected.sheetNames);
    setSheetData(inspected.sheets);

    const firstSheet = inspected.sheetNames[0];
    setActiveSheet(firstSheet);

    const rows = inspected.sheets[firstSheet]?.rows || [];
    setRawRows(rows);

    const autoMapped = autoMapHeaders(inspected.sheets[firstSheet]?.headers || []);
    setColumnMapping(autoMapped);

    setStep('mapping');
    showToast({
      title: 'Workbook Parsed',
      message: `Loaded ${rows.length} records across ${inspected.sheetNames.length} sheet(s).`,
      type: 'success',
    });
  };

  // Handle file selection (web file input)
  const handleFileChange = async (e: any) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const bytes = await readWebFileBytes(file);
      processLoadedBytes(file.name, bytes);
    } catch (err: any) {
      showToast({
        title: 'Error reading file',
        message: err.message || 'Please upload a valid .xlsx, .xls or .csv file.',
        type: 'error',
      });
    } finally {
      if (e.target) {
        try {
          e.target.value = '';
        } catch {}
      }
    }
  };

  const handleBrowsePress = async () => {
    if (Platform.OS === 'web') {
      fileInputRef.current?.click();
      return;
    }
    try {
      const picked = await pickNativeSpreadsheetFile();
      if (!picked) return;
      processLoadedBytes(picked.name, picked.bytes);
    } catch (err: any) {
      showToast({
        title: 'Error reading file',
        message: err.message || 'Could not read spreadsheet from mobile storage.',
        type: 'error',
      });
    }
  };

  // Switch sheet
  const handleSelectSheet = (name: string) => {
    setActiveSheet(name);
    const info = sheetData[name];
    if (!info) return;
    setRawRows(info.rows || []);
    const autoMapped = autoMapHeaders(info.headers);
    setColumnMapping(autoMapped);
  };

  // Proceed to preview
  const handleProceedToPreview = async () => {
    // Check if Name or Business Name, and Mobile are mapped
    const hasName = Object.values(columnMapping).includes('name');
    const hasBusiness = Object.values(columnMapping).includes('business_name');
    const hasMobile = Object.values(columnMapping).includes('mobile');

    if ((!hasName && !hasBusiness) || !hasMobile) {
      showToast({
        title: 'Missing Required Mapping',
        message: 'You must map at least "Contact Name" (or "Type of Business") and "Mobile / Contact Number" to continue.',
        type: 'error',
      });
      return;
    }

    const existing = await fetchExistingCustomersForDedup();
    const valResult = validateSheetRows(rawRows, columnMapping, existing);
    setValidationData(valResult);
    setStep('preview');
  };

  // Execute chunked import
  const handleStartImport = async () => {
    setStep('importing');
    try {
      const result = await executeChunkedImport(
        validationData.validatedRows,
        profile?.id || null,
        fileName,
        (p) => setProgress(p)
      );
      setImportResult(result);
      setStep('complete');

      setRecentBatches((prev) => [
        {
          id: result.batchId,
          file_name: fileName,
          imported_rows: result.importedCount,
          failed_rows: result.errorCount + result.skippedCount,
          created_at: new Date().toLocaleString(),
          status: 'completed',
        },
        ...prev,
      ]);

      showToast({
        title: 'Import Finished',
        message: `Successfully imported ${result.importedCount} business leads.`,
        type: 'success',
      });
    } catch (err: any) {
      showToast({
        title: 'Import Failed',
        message: err.message || 'An unexpected error occurred during batch import.',
        type: 'error',
      });
      setStep('preview');
    }
  };

  // Undo / Rollback
  const handleRollback = async (batchId: string) => {
    const res = await rollbackImportBatch(batchId);
    if (res.success) {
      setRecentBatches((prev) =>
        prev.map((b) => (b.id === batchId ? { ...b, status: 'rolled_back' } : b))
      );
      showToast({
        title: 'Import Reverted',
        message: `Successfully removed imported leads for batch ${batchId}.`,
        type: 'success',
      });
    } else {
      showToast({
        title: 'Rollback Failed',
        message: 'Could not undo this batch.',
        type: 'error',
      });
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#090d16' }} contentContainerStyle={{ padding: 24, gap: 24 }}>
      {/* Hidden file input for web */}
      {Platform.OS === 'web' && (
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
      )}

      {/* Header */}
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <FileSpreadsheet size={24} color="#06b6d4" />
          <Text style={{ fontSize: 24, fontWeight: '800', color: '#f8fafc' }}>
            Flexible Lead Import Engine
          </Text>
        </View>
        <Text style={{ fontSize: 14, color: '#94a3b8' }}>
          Upload client lists from Excel or CSV. Automatically reconciles messy column headers with intelligent synonym matching, sanitizes Indian phone numbers to E.164, and batches records with rollback safety.
        </Text>
      </View>

      {/* Workflow Tabs Indicator */}
      <View style={{ flexDirection: 'row', gap: 8, borderBottomWidth: 1, borderBottomColor: '#1e293b', paddingBottom: 12 }}>
        {[
          { key: 'upload', label: '1. Select File' },
          { key: 'mapping', label: '2. Header Mapping' },
          { key: 'preview', label: '3. Data Preview & Validation' },
          { key: 'complete', label: '4. Summary' },
        ].map((s) => {
          const isActive = step === s.key || (step === 'importing' && s.key === 'preview');
          return (
            <View
              key={s.key}
              style={{
                paddingVertical: 8,
                paddingHorizontal: 14,
                borderRadius: 8,
                backgroundColor: isActive ? '#1e293b' : 'transparent',
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: isActive ? '700' : '500',
                  color: isActive ? '#38bdf8' : '#64748b',
                }}
              >
                {s.label}
              </Text>
            </View>
          );
        })}
      </View>

      {/* STEP 1: UPLOAD */}
      {step === 'upload' && (
        <Card style={{ padding: 36, alignItems: 'center', gap: 16, borderStyle: 'dashed', borderWidth: 2, borderColor: '#334155' }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(6, 182, 212, 0.1)', justifyContent: 'center', alignItems: 'center' }}>
            <UploadCloud size={32} color="#06b6d4" />
          </View>
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: '#f8fafc' }}>
              Upload your customer list
            </Text>
            <Text style={{ fontSize: 13, color: '#94a3b8', textAlign: 'center', maxWidth: 450 }}>
              Supports .xlsx, .xls, and .csv files. Handles messy header names, dirty phones (+91, 0, dashes), and multi-sheet workbooks automatically.
            </Text>
          </View>

          <Button
            label={Platform.OS === 'web' ? 'Choose File (.xlsx, .xls, .csv)' : 'Choose Spreadsheet on Device'}
            variant="primary"
            onPress={handleBrowsePress}
          />
        </Card>
      )}

      {/* STEP 2: MAPPING */}
      {step === 'mapping' && (
        <Card style={{ gap: 20 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
                Map Column Headers ({fileName})
              </Text>
              <Text style={{ fontSize: 13, color: '#94a3b8' }}>
                Resonira's synonym matcher has pre-mapped likely columns. Adjust any fields below.
              </Text>
            </View>
            {sheetNames.length > 1 && (
              <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                <Layers size={14} color="#94a3b8" />
                <Text style={{ fontSize: 12, color: '#94a3b8' }}>Sheet:</Text>
                {sheetNames.map((s) => (
                  <Pressable
                    key={s}
                    onPress={() => handleSelectSheet(s)}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 4,
                      backgroundColor: activeSheet === s ? '#0284c7' : '#1e293b',
                    }}
                  >
                    <Text style={{ fontSize: 12, color: '#f8fafc' }}>{s}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          {/* Mapping Table */}
          <View style={{ gap: 10 }}>
            {sheetData[activeSheet]?.headers.map((rawHeader) => {
              const currentTarget = columnMapping[rawHeader] || '';
              return (
                <View
                  key={rawHeader}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: 12,
                    backgroundColor: '#0f172a',
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: '#1e293b',
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: '#e2e8f0' }}>
                      {rawHeader}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#64748b' }}>
                      Sample: {String(sheetData[activeSheet]?.previewRows[0]?.[rawHeader] || 'Empty')}
                    </Text>
                  </View>

                  <ArrowRight size={16} color="#64748b" style={{ marginHorizontal: 16 }} />

                  {Platform.OS === 'web' ? (
                    <select
                      value={currentTarget}
                      onChange={(e) => {
                        const val = e.target.value as TargetColumnKey;
                        setColumnMapping((prev) => ({
                          ...prev,
                          [rawHeader]: val || null,
                        }));
                      }}
                      style={{
                        padding: '8px 12px',
                        borderRadius: 6,
                        backgroundColor: '#1e293b',
                        color: '#f8fafc',
                        border: '1px solid #334155',
                        fontSize: 13,
                        outline: 'none',
                        minWidth: 200,
                      }}
                    >
                      <option value="">-- Ignore Column --</option>
                      {TARGET_COLUMNS.map((col) => (
                        <option key={col.key} value={col.key}>
                          {col.label} {col.required ? '*' : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <View style={{ gap: 6, alignItems: 'flex-end' }}>
                      <Pressable
                        onPress={() =>
                          setEditingHeaderNative(editingHeaderNative === rawHeader ? null : rawHeader)
                        }
                        style={{
                          paddingVertical: 6,
                          paddingHorizontal: 10,
                          borderRadius: 6,
                          backgroundColor: '#1e293b',
                          borderWidth: 1,
                          borderColor: currentTarget ? '#0d9488' : '#334155',
                        }}
                      >
                        <Text style={{ color: '#f8fafc', fontSize: 12, fontWeight: '600' }}>
                          {TARGET_COLUMNS.find((c) => c.key === currentTarget)?.label || 'Ignore Column'}
                        </Text>
                      </Pressable>
                      {editingHeaderNative === rawHeader && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, justifyContent: 'flex-end' }}>
                          <Pressable
                            onPress={() => {
                              setColumnMapping((prev) => ({ ...prev, [rawHeader]: null }));
                              setEditingHeaderNative(null);
                            }}
                            style={{ paddingVertical: 4, paddingHorizontal: 8, borderRadius: 4, backgroundColor: '#1e293b' }}
                          >
                            <Text style={{ fontSize: 11, color: '#94a3b8' }}>Ignore</Text>
                          </Pressable>
                          {TARGET_COLUMNS.map((col) => (
                            <Pressable
                              key={col.key}
                              onPress={() => {
                                setColumnMapping((prev) => ({ ...prev, [rawHeader]: col.key }));
                                setEditingHeaderNative(null);
                              }}
                              style={{
                                paddingVertical: 4,
                                paddingHorizontal: 8,
                                borderRadius: 4,
                                backgroundColor: currentTarget === col.key ? '#0d9488' : '#1e293b',
                              }}
                            >
                              <Text style={{ fontSize: 11, color: '#f8fafc' }}>{col.label}</Text>
                            </Pressable>
                          ))}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 8 }}>
            <Button label="Back" variant="ghost" onPress={() => setStep('upload')} />
            <Button label="Preview Validated Data" variant="primary" onPress={handleProceedToPreview} />
          </View>
        </Card>
      )}

      {/* STEP 3: PREVIEW & VALIDATION */}
      {(step === 'preview' || step === 'importing') && (
        <Card style={{ gap: 20 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
                Import Validation & Preview
              </Text>
              <Text style={{ fontSize: 13, color: '#94a3b8' }}>
                Review normalized records before committing to Resonira CRM database.
              </Text>
            </View>

            {/* Validation Metrics */}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Badge label={`${validationData.totalValid} Valid`} variant="green" />
              {validationData.totalDuplicates > 0 && (
                <Badge label={`${validationData.totalDuplicates} Duplicates`} variant="yellow" />
              )}
              {validationData.totalErrors > 0 && (
                <Badge label={`${validationData.totalErrors} Invalid`} variant="red" />
              )}
            </View>
          </View>

          {/* Progress bar if importing */}
          {step === 'importing' && (
            <View style={{ gap: 8, padding: 16, backgroundColor: '#0f172a', borderRadius: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 13, color: '#38bdf8', fontWeight: '600' }}>
                  Chunked Batch Insertion (500 rows/batch)...
                </Text>
                <Text style={{ fontSize: 13, color: '#94a3b8' }}>
                  {progress.current} / {progress.total} ({progress.percent}%)
                </Text>
              </View>
              <View style={{ height: 6, backgroundColor: '#1e293b', borderRadius: 3, overflow: 'hidden' }}>
                <View
                  style={{
                    width: `${progress.percent}%`,
                    height: '100%',
                    backgroundColor: '#06b6d4',
                  }}
                />
              </View>
            </View>
          )}

          {/* Preview Table */}
          <ScrollView horizontal style={{ borderWidth: 1, borderColor: '#1e293b', borderRadius: 8 }}>
            <View>
              {/* Table Header */}
              <View style={{ flexDirection: 'row', backgroundColor: '#0f172a', borderBottomWidth: 1, borderBottomColor: '#1e293b', paddingVertical: 10, paddingHorizontal: 14 }}>
                <Text style={{ width: 50, color: '#64748b', fontSize: 12, fontWeight: '700' }}>#</Text>
                <Text style={{ width: 140, color: '#64748b', fontSize: 12, fontWeight: '700' }}>STATUS</Text>
                <Text style={{ width: 160, color: '#64748b', fontSize: 12, fontWeight: '700' }}>CONTACT NAME</Text>
                <Text style={{ width: 180, color: '#64748b', fontSize: 12, fontWeight: '700' }}>BUSINESS NAME</Text>
                <Text style={{ width: 150, color: '#64748b', fontSize: 12, fontWeight: '700' }}>MOBILE (E.164)</Text>
                <Text style={{ width: 140, color: '#64748b', fontSize: 12, fontWeight: '700' }}>CITY</Text>
                <Text style={{ width: 180, color: '#64748b', fontSize: 12, fontWeight: '700' }}>VALIDATION / NOTES</Text>
              </View>

              {/* Rows */}
              {validationData.validatedRows.slice(0, 20).map((row) => (
                <View
                  key={row.rowIndex}
                  style={{
                    flexDirection: 'row',
                    borderBottomWidth: 1,
                    borderBottomColor: '#1e293b',
                    paddingVertical: 10,
                    paddingHorizontal: 14,
                    alignItems: 'center',
                    backgroundColor: !row.isValid ? 'rgba(239, 68, 68, 0.05)' : 'transparent',
                  }}
                >
                  <Text style={{ width: 50, color: '#64748b', fontSize: 12 }}>{row.rowIndex}</Text>
                  <View style={{ width: 140 }}>
                    {row.isValid ? (
                      row.isDuplicate ? (
                        <Badge label="Duplicate" variant="yellow" size="sm" />
                      ) : (
                        <Badge label="Ready" variant="green" size="sm" />
                      )
                    ) : (
                      <Badge label="Invalid" variant="red" size="sm" />
                    )}
                  </View>
                  <Text style={{ width: 160, color: '#f8fafc', fontSize: 13, fontWeight: '600' }}>
                    {row.name || '—'}
                  </Text>
                  <Text style={{ width: 180, color: '#94a3b8', fontSize: 13 }}>
                    {row.businessName || '—'}
                  </Text>
                  <Text style={{ width: 150, color: '#38bdf8', fontSize: 13, fontFamily: 'monospace' }}>
                    {row.mobile || '—'}
                  </Text>
                  <Text style={{ width: 140, color: '#94a3b8', fontSize: 13 }}>
                    {row.city || '—'}
                  </Text>
                  <Text style={{ width: 180, color: row.errors.length > 0 ? '#ef4444' : '#64748b', fontSize: 12 }}>
                    {row.errors.join(', ') || row.warnings.join(', ') || 'OK'}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>

          {validationData.validatedRows.length > 20 && (
            <Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center' }}>
              Showing first 20 preview records of {validationData.validatedRows.length} total rows.
            </Text>
          )}

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
            <Button
              label="Adjust Mapping"
              variant="ghost"
              disabled={step === 'importing'}
              onPress={() => setStep('mapping')}
            />
            <Button
              label={`Commit ${validationData.totalValid} Leads to CRM`}
              variant="primary"
              disabled={step === 'importing' || validationData.totalValid === 0}
              onPress={handleStartImport}
            />
          </View>
        </Card>
      )}

      {/* STEP 4: COMPLETE */}
      {step === 'complete' && importResult && (
        <Card style={{ padding: 32, alignItems: 'center', gap: 16 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(16, 185, 129, 0.1)', justifyContent: 'center', alignItems: 'center' }}>
            <CheckCircle2 size={32} color="#10b981" />
          </View>
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: '#f8fafc' }}>
              Batch Import Completed
            </Text>
            <Text style={{ fontSize: 14, color: '#94a3b8', textAlign: 'center' }}>
              Imported {importResult.importedCount} business leads into Resonira CRM.
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: 16 }}>
            <Badge label={`Batch ID: ${importResult.batchId}`} variant="blue" />
            <Badge label={`${importResult.skippedCount} Skipped`} variant="neutral" />
          </View>

          <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
            <Button
              label="Import Another File"
              variant="secondary"
              onPress={() => {
                setFileName('');
                setRawRows([]);
                setStep('upload');
              }}
            />
          </View>
        </Card>
      )}

      {/* RECENT BATCHES & ROLLBACK */}
      <Card style={{ gap: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#f8fafc' }}>
              Import Batches & Rollback History
            </Text>
            <Text style={{ fontSize: 12, color: '#94a3b8' }}>
              Every bulk import is tagged with an audit ID. You can roll back an entire batch in one click.
            </Text>
          </View>
        </View>

        <View style={{ gap: 10 }}>
          {recentBatches.map((batch) => (
            <View
              key={batch.id}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: 14,
                backgroundColor: '#0f172a',
                borderRadius: 8,
                borderWidth: 1,
                borderColor: '#1e293b',
              }}
            >
              <View style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#f8fafc' }}>
                    {batch.file_name}
                  </Text>
                  <Badge
                    label={batch.status === 'rolled_back' ? 'Rolled Back' : 'Active'}
                    variant={batch.status === 'rolled_back' ? 'neutral' : 'green'}
                    size="sm"
                  />
                </View>
                <Text style={{ fontSize: 12, color: '#64748b' }}>
                  {batch.created_at} • {batch.imported_rows} rows imported
                </Text>
              </View>

              {batch.status !== 'rolled_back' && (
                <Button
                  label="Undo / Revert"
                  variant="danger"
                  size="sm"
                  onPress={() => handleRollback(batch.id)}
                />
              )}
            </View>
          ))}
        </View>
      </Card>
    </ScrollView>
  );
}
