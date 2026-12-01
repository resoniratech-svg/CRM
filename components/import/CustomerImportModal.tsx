// ==============================================================================
// Resonira CRM: Customer Import Modal (Excel/CSV Bulk Ingestion)
// Automatically maps to: Name, Type of business, Contact no, Contacted Date, Status, Lead, Remarks
// ==============================================================================

import React, { useState, useRef } from 'react';
import { View, Text, ScrollView, Pressable, Platform } from 'react-native';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ArrowRight,
  Layers,
  Sparkles,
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
  ParsedSheetInfo,
  ValidatedImportRow,
} from '@/lib/import/importEngine';
import {
  autoMapHeaders,
  TARGET_COLUMNS,
  TargetColumnKey,
} from '@/lib/import/columnSynonyms';
import * as XLSX from 'xlsx';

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

  const [step, setStep] = useState<'upload' | 'mapping' | 'preview' | 'importing' | 'complete'>('upload');
  const [fileName, setFileName] = useState<string>('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState<string>('');
  const [sheetData, setSheetData] = useState<Record<string, ParsedSheetInfo>>({});
  const [rawRows, setRawRows] = useState<Record<string, any>[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, TargetColumnKey | null>>({});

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
    setValidationData({ validatedRows: [], totalValid: 0, totalErrors: 0, totalDuplicates: 0 });
    setProgress({ current: 0, total: 0, percent: 0 });
    setImportResult(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileChange = async (e: any) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const inspected = inspectWorkbook(buffer);
      setSheetNames(inspected.sheetNames);
      setSheetData(inspected.sheets);

      const firstSheet = inspected.sheetNames[0];
      setActiveSheet(firstSheet);

      const workbook = XLSX.read(buffer, { type: 'array' });
      const currentSheet = workbook.Sheets[firstSheet];
      const headerIdx = inspected.sheets[firstSheet]?.headerRowIndex || 0;
      const rows: Record<string, any>[] = XLSX.utils.sheet_to_json(currentSheet, {
        range: headerIdx,
        defval: '',
      });
      setRawRows(rows);

      const autoMapped = autoMapHeaders(inspected.sheets[firstSheet]?.headers || []);
      setColumnMapping(autoMapped);

      setStep('mapping');
      showToast('success', 'File Parsed', `Loaded ${rows.length} rows from "${file.name}".`);
    } catch (err: any) {
      showToast('error', 'Error Reading File', err.message || 'Please upload a valid Excel or CSV file.');
    }
  };

  const handleSelectSheet = (name: string) => {
    setActiveSheet(name);
    const info = sheetData[name];
    if (!info) return;
    const autoMapped = autoMapHeaders(info.headers);
    setColumnMapping(autoMapped);
  };

  const handleProceedToPreview = () => {
    const hasPhone = Object.values(columnMapping).includes('mobile');
    const hasName = Object.values(columnMapping).includes('name');

    if (!hasPhone && !hasName) {
      showToast('error', 'Mapping Missing', 'Please map at least Name or Contact No.');
      return;
    }

    const valResult = validateSheetRows(rawRows, columnMapping);
    setValidationData(valResult);
    setStep('preview');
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

      // Save to localStorage batches
      if (typeof window !== 'undefined') {
        try {
          const current = JSON.parse(localStorage.getItem('crm_import_batches') || '[]');
          current.unshift({
            id: result.batchId,
            file_name: fileName,
            total_rows: result.totalRows,
            imported_count: result.importedCount,
            failed_count: result.errorCount + result.skippedCount,
            created_at: new Date().toISOString(),
            status: 'completed',
          });
          localStorage.setItem('crm_import_batches', JSON.stringify(current.slice(0, 30)));
        } catch {}
      }

      // Invalidate customer queries so the UI updates IMMEDIATELY!
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      await queryClient.invalidateQueries({ queryKey: ['import_batches'] });

      showToast('success', 'Import Successful', `${result.importedCount} customers imported into database.`);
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
        padding: 16,
      }}
    >
      {Platform.OS === 'web' && (
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx, .xls, .csv"
          style={{ display: 'none' }}
          onChange={handleFileChange}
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
          maxHeight: '92%',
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
            paddingHorizontal: 20,
            paddingVertical: 16,
            borderBottomWidth: 1,
            borderBottomColor: '#1e293b',
            backgroundColor: '#0d1724',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <FileSpreadsheet size={20} color="#2dd4bf" />
            <Text style={{ fontSize: 17, fontWeight: '700', color: '#f8fafc' }}>
              Import Customer Leads (Excel / CSV)
            </Text>
          </View>
          <Pressable onPress={handleClose} style={{ padding: 6, borderRadius: 6, backgroundColor: '#1e293b' }}>
            <X size={16} color="#94a3b8" />
          </Pressable>
        </View>

        {/* Wizard Steps Bar */}
        <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#1e293b', backgroundColor: '#090d16', paddingHorizontal: 20 }}>
          {[
            { key: 'upload', label: '1. Select File' },
            { key: 'mapping', label: '2. Header Mapping' },
            { key: 'preview', label: '3. Preview & Validation' },
            { key: 'complete', label: '4. Done' },
          ].map((s) => {
            const isActive = step === s.key || (step === 'importing' && s.key === 'preview');
            return (
              <View
                key={s.key}
                style={{
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                  borderBottomWidth: 2,
                  borderBottomColor: isActive ? '#0d9488' : 'transparent',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: isActive ? '700' : '500', color: isActive ? '#2dd4bf' : '#64748b' }}>
                  {s.label}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Modal Body */}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 16 }}>
          {/* STEP 1: UPLOAD */}
          {step === 'upload' && (
            <Card style={{ padding: 36, alignItems: 'center', gap: 16, borderStyle: 'dashed', borderWidth: 2, borderColor: '#334155' }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(13, 148, 136, 0.1)', justifyContent: 'center', alignItems: 'center' }}>
                <UploadCloud size={32} color="#0d9488" />
              </View>
              <View style={{ alignItems: 'center', gap: 4 }}>
                <Text style={{ fontSize: 18, fontWeight: '700', color: '#f8fafc' }}>
                  Upload customer spreadsheet
                </Text>
                <Text style={{ fontSize: 13, color: '#94a3b8', textAlign: 'center', maxWidth: 460 }}>
                  Select an .xlsx, .xls, or .csv file. Columns like Name, Type of business, Contact no, Contacted Date, Status, Lead, Remarks are matched automatically.
                </Text>
              </View>
              <Button
                title="Browse Computer (.xlsx, .csv)"
                variant="primary"
                size="md"
                onPress={() => fileInputRef.current?.click()}
              />
            </Card>
          )}

          {/* STEP 2: MAPPING */}
          {step === 'mapping' && (
            <View style={{ gap: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
                    Verify Column Mapping ({fileName})
                  </Text>
                  <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                    Match headers from your file with the 7 standard CRM columns.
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
                  return (
                    <View
                      key={rawHeader}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: 12,
                        backgroundColor: '#1e293b',
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: '#334155',
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '600', color: '#f8fafc' }}>
                          {rawHeader}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#64748b' }}>
                          Sample: {String(sheetData[activeSheet]?.previewRows[0]?.[rawHeader] || 'Empty')}
                        </Text>
                      </View>
                      <ArrowRight size={14} color="#64748b" style={{ marginHorizontal: 12 }} />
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
                            minWidth: 190,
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
                        <Text style={{ color: '#f8fafc' }}>{currentTarget || 'Ignored'}</Text>
                      )}
                    </View>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <Button title="Back" variant="ghost" size="sm" onPress={() => setStep('upload')} />
                <Button title="Preview Data →" variant="primary" size="sm" onPress={handleProceedToPreview} />
              </View>
            </View>
          )}

          {/* STEP 3: PREVIEW & VALIDATION */}
          {(step === 'preview' || step === 'importing') && (
            <View style={{ gap: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
                    Data Preview & Validation
                  </Text>
                  <Text style={{ fontSize: 12, color: '#94a3b8' }}>
                    Confirm data before inserting into Supabase database.
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Badge label={`${validationData.totalValid} Valid`} variant="success" size="sm" />
                  {validationData.totalErrors > 0 && (
                    <Badge label={`${validationData.totalErrors} Invalid`} variant="danger" size="sm" />
                  )}
                </View>
              </View>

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
                    <Text style={{ width: 40, color: '#64748b', fontSize: 11, fontWeight: '700' }}>#</Text>
                    <Text style={{ width: 140, color: '#64748b', fontSize: 11, fontWeight: '700' }}>NAME</Text>
                    <Text style={{ width: 150, color: '#64748b', fontSize: 11, fontWeight: '700' }}>TYPE OF BUSINESS</Text>
                    <Text style={{ width: 130, color: '#64748b', fontSize: 11, fontWeight: '700' }}>CONTACT NO</Text>
                    <Text style={{ width: 110, color: '#64748b', fontSize: 11, fontWeight: '700' }}>STATUS</Text>
                    <Text style={{ width: 90, color: '#64748b', fontSize: 11, fontWeight: '700' }}>LEAD</Text>
                    <Text style={{ width: 160, color: '#64748b', fontSize: 11, fontWeight: '700' }}>REMARKS</Text>
                  </View>
                  {validationData.validatedRows.slice(0, 15).map((row) => (
                    <View
                      key={row.rowIndex}
                      style={{
                        flexDirection: 'row',
                        borderBottomWidth: 1,
                        borderBottomColor: '#1e293b',
                        paddingVertical: 8,
                        paddingHorizontal: 12,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ width: 40, color: '#64748b', fontSize: 12 }}>{row.rowIndex}</Text>
                      <Text style={{ width: 140, color: '#f8fafc', fontSize: 12, fontWeight: '600' }} numberOfLines={1}>{row.name || '—'}</Text>
                      <Text style={{ width: 150, color: '#2dd4bf', fontSize: 12 }} numberOfLines={1}>{row.businessName || '—'}</Text>
                      <Text style={{ width: 130, color: '#e2e8f0', fontSize: 12, fontFamily: 'monospace' }}>{row.mobile || '—'}</Text>
                      <Text style={{ width: 110, color: '#94a3b8', fontSize: 12 }}>{row.status || 'New'}</Text>
                      <Text style={{ width: 90, color: '#f59e0b', fontSize: 12 }}>{row.lead || 'Warm'}</Text>
                      <Text style={{ width: 160, color: '#94a3b8', fontSize: 12 }} numberOfLines={1}>{row.notes || '—'}</Text>
                    </View>
                  ))}
                </View>
              </ScrollView>
              {validationData.validatedRows.length > 15 && (
                <Text style={{ fontSize: 11, color: '#64748b', textAlign: 'center' }}>
                  Showing first 15 preview rows of {validationData.validatedRows.length} total rows.
                </Text>
              )}

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <Button title="Back" variant="ghost" size="sm" onPress={() => setStep('mapping')} disabled={step === 'importing'} />
                <Button
                  title={step === 'importing' ? 'Importing...' : `Import ${validationData.totalValid} Leads`}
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
            <Card style={{ padding: 32, alignItems: 'center', gap: 16 }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(16, 185, 129, 0.15)', justifyContent: 'center', alignItems: 'center' }}>
                <CheckCircle2 size={36} color="#10b981" />
              </View>
              <Text style={{ fontSize: 20, fontWeight: '800', color: '#f8fafc', textAlign: 'center' }}>
                Import Completed!
              </Text>
              <Text style={{ fontSize: 14, color: '#94a3b8', textAlign: 'center', maxWidth: 440 }}>
                Successfully imported <Text style={{ color: '#10b981', fontWeight: '700' }}>{importResult.importedCount} customers</Text> from <Text style={{ color: '#f8fafc', fontWeight: '600' }}>{fileName}</Text>. They are now live in your customer directory.
              </Text>

              <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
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
