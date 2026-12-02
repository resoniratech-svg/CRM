// ==============================================================================
// Resonira CRM: Customer Import Modal (Excel/CSV Bulk Ingestion)
// Works cleanly on Desktop Web, Mobile Web, Android & iOS with Smart Dedup
// ==============================================================================

import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Platform,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Layers,
  X,
} from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/components/ui/Toast';
import { useQueryClient } from '@tanstack/react-query';
import {
  inspectWorkbook,
  validateSheetRows,
  executeChunkedImport,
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

interface CustomerImportModalProps {
  visible: boolean;
  onClose: () => void;
  onImportSuccess?: (batchId: string, count: number) => void;
}

export const CustomerImportModal: React.FC<CustomerImportModalProps> = ({
  visible,
  onClose,
  onImportSuccess,
}) => {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<any>(null);
  const { width } = useWindowDimensions();
  const isCompact = width < 640;

  const [step, setStep] = useState<'upload' | 'mapping' | 'preview' | 'importing' | 'complete'>('upload');
  const [fileName, setFileName] = useState<string>('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState<string>('');
  const [sheetData, setSheetData] = useState<Record<string, ParsedSheetInfo>>({});
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, TargetColumnKey | null>>({});
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [editingHeaderNative, setEditingHeaderNative] = useState<string | null>(null);

  const [validationData, setValidationData] = useState<{
    validatedRows: ValidatedImportRow[];
    totalValid: number;
    totalErrors: number;
    totalDuplicates: number;
  }>({ validatedRows: [], totalValid: 0, totalErrors: 0, totalDuplicates: 0 });

  const [progress, setProgress] = useState<{ current: number; total: number; percent: number }>({
    current: 0,
    total: 0,
    percent: 0,
  });
  const [importResult, setImportResult] = useState<any>(null);

  if (!visible) return null;

  const resetState = () => {
    setStep('upload');
    setFileName('');
    setSheetNames([]);
    setActiveSheet('');
    setSheetData({});
    setRawRows([]);
    setColumnMapping({});
    setCheckingDuplicates(false);
    setEditingHeaderNative(null);
    setValidationData({ validatedRows: [], totalValid: 0, totalErrors: 0, totalDuplicates: 0 });
    setProgress({ current: 0, total: 0, percent: 0 });
    setImportResult(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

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

    const firstInfo = inspected.sheets[firstSheet];
    const rows = firstInfo?.rows || [];
    setRawRows(rows);

    const autoMapped = autoMapHeaders(firstInfo?.headers || []);
    setColumnMapping(autoMapped);

    setStep('mapping');
    showToast('success', 'File Parsed', `Loaded ${rows.length} rows from "${name}".`);
  };

  const handleWebFileChange = async (e: any) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const bytes = await readWebFileBytes(file);
      processLoadedBytes(file.name, bytes);
    } catch (err: any) {
      showToast('error', 'Error Reading File', err.message || 'Please upload a valid Excel or CSV file.');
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
      showToast('error', 'Error Reading File', err.message || 'Could not open spreadsheet file on device.');
    }
  };

  const handleSelectSheet = (name: string) => {
    setActiveSheet(name);
    const info = sheetData[name];
    if (!info) return;
    setRawRows(info.rows || []);
    const autoMapped = autoMapHeaders(info.headers);
    setColumnMapping(autoMapped);
  };

  const handleProceedToPreview = async () => {
    const hasPhone = Object.values(columnMapping).includes('mobile');
    const hasName = Object.values(columnMapping).includes('name');

    if (!hasPhone && !hasName) {
      showToast('error', 'Mapping Missing', 'Please map at least Name or Contact No.');
      return;
    }

    setCheckingDuplicates(true);
    try {
      const existingCustomers = await fetchExistingCustomersForDedup();
      const valResult = validateSheetRows(rawRows, columnMapping, existingCustomers);
      setValidationData(valResult);
      setStep('preview');
    } catch (err: any) {
      showToast('error', 'Validation Failed', err?.message || 'Could not check duplicates.');
    } finally {
      setCheckingDuplicates(false);
    }
  };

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

      if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
        try {
          const current = JSON.parse(localStorage.getItem('crm_import_batches') || '[]');
          current.unshift({
            id: result.batchId,
            file_name: fileName,
            total_rows: result.totalRows,
            imported_count: result.importedCount,
            skipped_count: result.skippedCount,
            failed_count: result.errorCount + result.invalidCount,
            created_at: new Date().toISOString(),
            status: 'completed',
          });
          localStorage.setItem('crm_import_batches', JSON.stringify(current.slice(0, 30)));
        } catch {}
      }

      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      await queryClient.invalidateQueries({ queryKey: ['import_batches'] });

      showToast(
        'success',
        'Import Successful',
        `${result.importedCount} new leads imported (${result.duplicateCount} duplicates skipped).`
      );
      onImportSuccess?.(result.batchId, result.importedCount);
    } catch (err: any) {
      showToast('error', 'Import Failed', err.message);
      setStep('preview');
    }
  };

  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.85)',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 9999,
        padding: isCompact ? 8 : 16,
      }}
    >
      {Platform.OS === 'web' && (
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
          style={{ display: 'none' }}
          onChange={handleWebFileChange}
        />
      )}

      <View
        style={{
          backgroundColor: '#0f172a',
          borderRadius: 16,
          borderWidth: 1,
          borderColor: '#1e293b',
          width: '100%',
          maxWidth: 880,
          maxHeight: isCompact ? '95%' : '92%',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 20 },
          shadowOpacity: 0.5,
          shadowRadius: 30,
        }}
      >
        {/* Modal Header */}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingHorizontal: isCompact ? 14 : 20,
            paddingVertical: isCompact ? 12 : 16,
            borderBottomWidth: 1,
            borderBottomColor: '#1e293b',
            backgroundColor: '#0d1724',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginRight: 8 }}>
            <FileSpreadsheet size={20} color="#2dd4bf" />
            <Text style={{ fontSize: isCompact ? 15 : 17, fontWeight: '700', color: '#f8fafc' }} numberOfLines={1}>
              Import Customer Leads (Excel / CSV)
            </Text>
          </View>
          <Pressable onPress={handleClose} style={{ padding: 6, borderRadius: 6, backgroundColor: '#1e293b' }}>
            <X size={16} color="#94a3b8" />
          </Pressable>
        </View>

        {/* Wizard Steps Bar (scrollable on mobile) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ borderBottomWidth: 1, borderBottomColor: '#1e293b', backgroundColor: '#090d16', flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: isCompact ? 10 : 20 }}
        >
          {[
            { key: 'upload', label: '1. Select File' },
            { key: 'mapping', label: '2. Header Mapping' },
            { key: 'preview', label: '3. Dedup & Preview' },
            { key: 'complete', label: '4. Done' },
          ].map((s) => {
            const isActive = step === s.key || (step === 'importing' && s.key === 'preview');
            return (
              <View
                key={s.key}
                style={{
                  paddingVertical: 11,
                  paddingHorizontal: isCompact ? 10 : 16,
                  borderBottomWidth: 2,
                  borderBottomColor: isActive ? '#0d9488' : 'transparent',
                }}
              >
                <Text style={{ fontSize: isCompact ? 12 : 13, fontWeight: isActive ? '700' : '500', color: isActive ? '#2dd4bf' : '#64748b' }}>
                  {s.label}
                </Text>
              </View>
            );
          })}
        </ScrollView>

        {/* Modal Body */}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: isCompact ? 14 : 20, gap: 16 }}>
          {/* STEP 1: UPLOAD */}
          {step === 'upload' && (
            <Card style={{ padding: isCompact ? 22 : 36, alignItems: 'center', gap: 16, borderStyle: 'dashed', borderWidth: 2, borderColor: '#334155' }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(13, 148, 136, 0.1)', justifyContent: 'center', alignItems: 'center' }}>
                <UploadCloud size={32} color="#0d9488" />
              </View>
              <View style={{ alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 18, fontWeight: '700', color: '#f8fafc', textAlign: 'center' }}>
                  Upload customer spreadsheet
                </Text>
                <Text style={{ fontSize: 13, color: '#94a3b8', textAlign: 'center', maxWidth: 460 }}>
                  Select an .xlsx, .xls, or .csv file from your phone or computer. Duplicate checks skip repeated rows while preserving multi-business leads.
                </Text>
              </View>
              <Button
                title={Platform.OS === 'web' ? 'Choose File (.xlsx, .xls, .csv)' : 'Choose Spreadsheet on Device'}
                variant="primary"
                size="md"
                onPress={handleBrowsePress}
              />
            </Card>
          )}

          {/* STEP 2: MAPPING */}
          {step === 'mapping' && (
            <View style={{ gap: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <View style={{ flex: 1, minWidth: 200 }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
                    Verify Column Mapping ({fileName})
                  </Text>
                  <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                    Match headers from your file with CRM fields.
                  </Text>
                </View>
                {sheetNames.length > 1 && (
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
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
                          backgroundColor: activeSheet === s ? '#0d9488' : '#1e293b',
                        }}
                      >
                        <Text style={{ fontSize: 12, color: '#f8fafc' }}>{s}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>

              <View style={{ gap: 8 }}>
                {sheetData[activeSheet]?.headers.map((rawHeader) => {
                  const currentTarget = columnMapping[rawHeader] || '';
                  const currentLabel =
                    TARGET_COLUMNS.find((c) => c.key === currentTarget)?.label || '-- Ignore Column --';
                  const isEditingThis = editingHeaderNative === rawHeader;

                  return (
                    <View
                      key={rawHeader}
                      style={{
                        padding: 12,
                        backgroundColor: '#1e293b',
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: '#334155',
                        gap: 8,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: isCompact ? 'column' : 'row',
                          alignItems: isCompact ? 'stretch' : 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13, fontWeight: '600', color: '#f8fafc' }}>
                            {rawHeader}
                          </Text>
                          <Text style={{ fontSize: 11, color: '#64748b' }} numberOfLines={1}>
                            Sample: {String(sheetData[activeSheet]?.previewRows[0]?.[rawHeader] || 'Empty')}
                          </Text>
                        </View>
                        {!isCompact && <ArrowRight size={14} color="#64748b" style={{ marginHorizontal: 8 }} />}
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
                              backgroundColor: '#0f172a',
                              color: '#f8fafc',
                              border: '1px solid #475569',
                              fontSize: 13,
                              outline: 'none',
                              minWidth: isCompact ? '100%' : 190,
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
                          <Pressable
                            onPress={() =>
                              setEditingHeaderNative(isEditingThis ? null : rawHeader)
                            }
                            style={{
                              paddingVertical: 8,
                              paddingHorizontal: 12,
                              borderRadius: 6,
                              backgroundColor: '#0f172a',
                              borderWidth: 1,
                              borderColor: currentTarget ? '#0d9488' : '#475569',
                            }}
                          >
                            <Text style={{ color: '#f8fafc', fontSize: 13, fontWeight: '600' }}>
                              {currentLabel}
                            </Text>
                          </Pressable>
                        )}
                      </View>

                      {Platform.OS !== 'web' && isEditingThis && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 }}>
                          <Pressable
                            onPress={() => {
                              setColumnMapping((prev) => ({ ...prev, [rawHeader]: null }));
                              setEditingHeaderNative(null);
                            }}
                            style={{
                              paddingVertical: 5,
                              paddingHorizontal: 9,
                              borderRadius: 6,
                              backgroundColor: !currentTarget ? '#0d9488' : '#0f172a',
                              borderWidth: 1,
                              borderColor: '#334155',
                            }}
                          >
                            <Text style={{ fontSize: 11, color: '#f8fafc' }}>Ignore</Text>
                          </Pressable>
                          {TARGET_COLUMNS.map((col) => (
                            <Pressable
                              key={col.key}
                              onPress={() => {
                                setColumnMapping((prev) => ({ ...prev, [rawHeader]: col.key }));
                                setEditingHeaderNative(null);
                              }}
                              style={{
                                paddingVertical: 5,
                                paddingHorizontal: 9,
                                borderRadius: 6,
                                backgroundColor: currentTarget === col.key ? '#0d9488' : '#0f172a',
                                borderWidth: 1,
                                borderColor: currentTarget === col.key ? '#2dd4bf' : '#334155',
                              }}
                            >
                              <Text style={{ fontSize: 11, color: '#f8fafc', fontWeight: '600' }}>
                                {col.label}{col.required ? ' *' : ''}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <Button title="Back" variant="ghost" size="sm" onPress={() => setStep('upload')} />
                <Button
                  title={checkingDuplicates ? 'Checking Duplicates...' : 'Check Duplicates & Preview →'}
                  variant="primary"
                  size="sm"
                  loading={checkingDuplicates}
                  onPress={handleProceedToPreview}
                />
              </View>
            </View>
          )}

          {/* STEP 3: PREVIEW & DEDUP VALIDATION */}
          {(step === 'preview' || step === 'importing') && (
            <View style={{ gap: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <View>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
                    Duplicate Check & Data Preview
                  </Text>
                  <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                    Exact matches &amp; Name+Mobile rows without new details are automatically skipped.
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <Badge label={`${validationData.totalValid} New to Import`} variant="success" size="sm" />
                  {validationData.totalDuplicates > 0 && (
                    <Badge label={`${validationData.totalDuplicates} Duplicates Skipped`} variant="warning" size="sm" />
                  )}
                  {validationData.totalErrors > 0 && (
                    <Badge label={`${validationData.totalErrors} Invalid`} variant="danger" size="sm" />
                  )}
                </View>
              </View>

              {validationData.totalDuplicates > 0 && (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    padding: 12,
                    borderRadius: 8,
                    backgroundColor: 'rgba(245, 158, 11, 0.1)',
                    borderWidth: 1,
                    borderColor: 'rgba(245, 158, 11, 0.35)',
                  }}
                >
                  <AlertTriangle size={16} color="#fbbf24" />
                  <Text style={{ flex: 1, fontSize: 12, color: '#fde68a', lineHeight: 18 }}>
                    {validationData.totalDuplicates} duplicate row(s) will be skipped automatically to protect CRM data consistency. Multi-business rows with distinct details will still be imported.
                  </Text>
                </View>
              )}

              {step === 'importing' && (
                <View style={{ gap: 6, padding: 14, backgroundColor: '#0d1724', borderRadius: 8, borderWidth: 1, borderColor: '#0d9488' }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 13, color: '#2dd4bf', fontWeight: '600' }}>
                      Importing into Supabase...
                    </Text>
                    <Text style={{ fontSize: 13, color: '#94a3b8' }}>
                      {progress.current} / {progress.total} ({progress.percent}%)
                    </Text>
                  </View>
                  <View style={{ height: 6, backgroundColor: '#1e293b', borderRadius: 3, overflow: 'hidden' }}>
                    <View style={{ width: `${progress.percent}%`, height: '100%', backgroundColor: '#0d9488' }} />
                  </View>
                </View>
              )}

              {/* Preview Table */}
              <ScrollView horizontal style={{ borderWidth: 1, borderColor: '#1e293b', borderRadius: 8 }}>
                <View>
                  <View style={{ flexDirection: 'row', backgroundColor: '#0d1724', borderBottomWidth: 1, borderBottomColor: '#1e293b', paddingVertical: 8, paddingHorizontal: 12 }}>
                    <Text style={{ width: 38, color: '#64748b', fontSize: 11, fontWeight: '700' }}>#</Text>
                    <Text style={{ width: 130, color: '#64748b', fontSize: 11, fontWeight: '700' }}>ACTION</Text>
                    <Text style={{ width: 140, color: '#64748b', fontSize: 11, fontWeight: '700' }}>NAME</Text>
                    <Text style={{ width: 150, color: '#64748b', fontSize: 11, fontWeight: '700' }}>TYPE OF BUSINESS</Text>
                    <Text style={{ width: 130, color: '#64748b', fontSize: 11, fontWeight: '700' }}>CONTACT NO</Text>
                    <Text style={{ width: 100, color: '#64748b', fontSize: 11, fontWeight: '700' }}>STATUS</Text>
                    <Text style={{ width: 85, color: '#64748b', fontSize: 11, fontWeight: '700' }}>LEAD</Text>
                    <Text style={{ width: 160, color: '#64748b', fontSize: 11, fontWeight: '700' }}>REMARKS</Text>
                  </View>
                  {validationData.validatedRows.slice(0, 25).map((row) => {
                    const actionText = !row.isValid
                      ? 'Invalid'
                      : row.isDuplicate
                      ? row.duplicateReason === 'exact'
                        ? 'Skip (Exact Dup)'
                        : 'Skip (Dup Empty)'
                      : 'Import';
                    const actionColor = !row.isValid
                      ? '#f87171'
                      : row.isDuplicate
                      ? '#fbbf24'
                      : '#34d399';
                    return (
                      <View
                        key={row.rowIndex}
                        style={{
                          flexDirection: 'row',
                          borderBottomWidth: 1,
                          borderBottomColor: '#1e293b',
                          paddingVertical: 8,
                          paddingHorizontal: 12,
                          alignItems: 'center',
                          backgroundColor: row.isDuplicate ? 'rgba(245,158,11,0.04)' : 'transparent',
                        }}
                      >
                        <Text style={{ width: 38, color: '#64748b', fontSize: 12 }}>{row.rowIndex}</Text>
                        <Text style={{ width: 130, color: actionColor, fontSize: 11, fontWeight: '700' }} numberOfLines={1}>
                          {actionText}
                        </Text>
                        <Text style={{ width: 140, color: '#f8fafc', fontSize: 12, fontWeight: '600' }} numberOfLines={1}>{row.name || '—'}</Text>
                        <Text style={{ width: 150, color: '#2dd4bf', fontSize: 12 }} numberOfLines={1}>{row.businessName || '—'}</Text>
                        <Text style={{ width: 130, color: '#e2e8f0', fontSize: 12, fontFamily: 'monospace' }}>{row.mobile || '—'}</Text>
                        <Text style={{ width: 100, color: '#94a3b8', fontSize: 12 }}>{row.status || 'New'}</Text>
                        <Text style={{ width: 85, color: '#f59e0b', fontSize: 12 }}>{row.lead || 'Cold'}</Text>
                        <Text style={{ width: 160, color: '#94a3b8', fontSize: 12 }} numberOfLines={1}>{row.notes || '—'}</Text>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
              {validationData.validatedRows.length > 25 && (
                <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'center' }}>
                  Showing first 25 preview rows of {validationData.validatedRows.length} total rows.
                </Text>
              )}

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <Button title="Back" variant="ghost" size="sm" onPress={() => setStep('mapping')} disabled={step === 'importing'} />
                <Button
                  title={step === 'importing' ? 'Importing...' : `Import ${validationData.totalValid} New Leads`}
                  variant="primary"
                  size="sm"
                  onPress={handleStartImport}
                  loading={step === 'importing'}
                  disabled={validationData.totalValid === 0}
                />
              </View>
            </View>
          )}

          {/* STEP 4: COMPLETE */}
          {step === 'complete' && importResult && (
            <Card style={{ padding: isCompact ? 20 : 32, alignItems: 'center', gap: 16 }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(16, 185, 129, 0.15)', justifyContent: 'center', alignItems: 'center' }}>
                <CheckCircle2 size={36} color="#10b981" />
              </View>
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#f8fafc', textAlign: 'center' }}>
                Import Completed!
              </Text>
              <Text style={{ fontSize: 14, color: '#94a3b8', textAlign: 'center', maxWidth: 460 }}>
                Imported <Text style={{ color: '#10b981', fontWeight: '700' }}>{importResult.importedCount} new customer(s)</Text> from <Text style={{ color: '#f8fafc', fontWeight: '600' }}>{fileName}</Text>.
                {importResult.duplicateCount > 0
                  ? ` Skipped ${importResult.duplicateCount} duplicate row(s).`
                  : ''}
              </Text>

              <View style={{ flexDirection: 'row', gap: 12, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Button
                  title="View Customers"
                  variant="primary"
                  size="md"
                  onPress={handleClose}
                />
                <Button
                  title="Import Another File"
                  variant="outline"
                  size="md"
                  onPress={resetState}
                />
              </View>
            </Card>
          )}
        </ScrollView>
      </View>
    </View>
  );
};
