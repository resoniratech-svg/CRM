// ==============================================================================
// Cross-Platform Calendar Date Picker & Visual Time Picker
// Works identically on Mobile Web, Desktop Web, Android & iOS without manual typing bugs
// ==============================================================================

import React, { useMemo, useState, useEffect } from 'react';
import {
  Modal as RNModal,
  View,
  Text,
  Pressable,
  ScrollView,
} from 'react-native';
import { Calendar, Clock, ChevronLeft, ChevronRight, X, Minus, Plus } from 'lucide-react-native';

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toHm24(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function parseYmd(str?: string): Date | null {
  if (!str) return null;
  const iso = str.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const dmy = str.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function parseHm(str?: string): { hour12: number; minute: number; period: 'AM' | 'PM' } | null {
  if (!str) return null;
  const m = str.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const minute = Number(m[2]);
  if (minute < 0 || minute > 59) return null;
  const mer = m[3]?.toUpperCase() as 'AM' | 'PM' | undefined;
  if (mer) {
    if (h < 1 || h > 12) return null;
    return { hour12: h, minute, period: mer };
  }
  if (h < 0 || h > 23) return null;
  const period: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return { hour12, minute, period };
}

function formatReadableDate(str?: string): string {
  const d = parseYmd(str);
  if (!d) return '';
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatReadableTime(str?: string): string {
  const parsed = parseHm(str);
  if (!parsed) return '';
  return `${String(parsed.hour12).padStart(2, '0')}:${String(parsed.minute).padStart(2, '0')} ${parsed.period}`;
}

interface DatePickerFieldProps {
  value: string;
  onChange: (ymd: string) => void;
  placeholder?: string;
  minDate?: string;
  maxDate?: string;
  hasError?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
}

export const DatePickerField: React.FC<DatePickerFieldProps> = ({
  value,
  onChange,
  placeholder = 'Select date',
  minDate,
  maxDate,
  hasError = false,
  compact = false,
  accessibilityLabel = 'Select Date',
}) => {
  const [open, setOpen] = useState(false);

  const initialAnchor = useMemo(() => {
    return parseYmd(value) || parseYmd(minDate) || new Date();
  }, [value, minDate]);

  const [viewYear, setViewYear] = useState(initialAnchor.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialAnchor.getMonth());

  useEffect(() => {
    if (open) {
      const anchor = parseYmd(value) || parseYmd(minDate) || new Date();
      setViewYear(anchor.getFullYear());
      setViewMonth(anchor.getMonth());
    }
  }, [open, value, minDate]);

  const todayYmd = toYmd(new Date());
  const tomorrowD = new Date();
  tomorrowD.setDate(tomorrowD.getDate() + 1);
  const tomorrowYmd = toYmd(tomorrowD);

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; ymd: string | null }> = [];
    for (let i = 0; i < firstDay; i++) {
      cells.push({ day: null, ymd: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = toYmd(new Date(viewYear, viewMonth, d));
      cells.push({ day: d, ymd });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, ymd: null });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const isDisabledYmd = (ymd: string | null) => {
    if (!ymd) return true;
    if (minDate && ymd < minDate) return true;
    if (maxDate && ymd > maxDate) return true;
    return false;
  };

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const display = formatReadableDate(value);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityLabel={accessibilityLabel}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: compact ? '#090d16' : '#1e293b',
          borderWidth: 1,
          borderColor: hasError ? '#ef4444' : display ? '#0d9488' : '#334155',
          borderRadius: 8,
          paddingHorizontal: 12,
          paddingVertical: compact ? 8 : 11,
          minHeight: compact ? 38 : 44,
        }}
      >
        <Text
          style={{
            fontSize: compact ? 13 : 14,
            fontWeight: display ? '600' : '400',
            color: display ? '#f8fafc' : '#64748b',
          }}
        >
          {display || placeholder}
        </Text>
        <Calendar size={16} color={display ? '#2dd4bf' : '#94a3b8'} />
      </Pressable>

      <RNModal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.78)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <Pressable
            onPress={() => setOpen(false)}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <View
            style={{
              width: '100%',
              maxWidth: 360,
              backgroundColor: '#0f172a',
              borderRadius: 16,
              borderWidth: 1,
              borderColor: '#334155',
              padding: 16,
              gap: 14,
            }}
          >
            {/* Header */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Calendar size={18} color="#2dd4bf" />
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }}>
                  Select Date
                </Text>
              </View>
              <Pressable
                onPress={() => setOpen(false)}
                style={{ padding: 6, borderRadius: 6, backgroundColor: '#1e293b' }}
              >
                <X size={15} color="#94a3b8" />
              </Pressable>
            </View>

            {/* Quick Date Shortcuts */}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {!isDisabledYmd(todayYmd) && (
                <Pressable
                  onPress={() => {
                    onChange(todayYmd);
                    setOpen(false);
                  }}
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 8,
                    alignItems: 'center',
                    backgroundColor: value === todayYmd ? '#0d9488' : '#1e293b',
                    borderWidth: 1,
                    borderColor: value === todayYmd ? '#2dd4bf' : '#334155',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#f8fafc' }}>Today</Text>
                </Pressable>
              )}
              {!isDisabledYmd(tomorrowYmd) && (
                <Pressable
                  onPress={() => {
                    onChange(tomorrowYmd);
                    setOpen(false);
                  }}
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 8,
                    alignItems: 'center',
                    backgroundColor: value === tomorrowYmd ? '#0d9488' : '#1e293b',
                    borderWidth: 1,
                    borderColor: value === tomorrowYmd ? '#2dd4bf' : '#334155',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#f8fafc' }}>Tomorrow</Text>
                </Pressable>
              )}
            </View>

            {/* Month Navigator */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 }}>
              <Pressable
                onPress={goPrevMonth}
                style={{ padding: 8, borderRadius: 8, backgroundColor: '#1e293b' }}
              >
                <ChevronLeft size={16} color="#e2e8f0" />
              </Pressable>
              <Text style={{ fontSize: 15, fontWeight: '700', color: '#f8fafc' }}>
                {monthLabel}
              </Text>
              <Pressable
                onPress={goNextMonth}
                style={{ padding: 8, borderRadius: 8, backgroundColor: '#1e293b' }}
              >
                <ChevronRight size={16} color="#e2e8f0" />
              </Pressable>
            </View>

            {/* Weekday Header */}
            <View style={{ flexDirection: 'row' }}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wd) => (
                <Text
                  key={wd}
                  style={{
                    flex: 1,
                    textAlign: 'center',
                    fontSize: 11,
                    fontWeight: '700',
                    color: '#64748b',
                    paddingBottom: 6,
                  }}
                >
                  {wd}
                </Text>
              ))}
            </View>

            {/* Calendar Grid */}
            <View style={{ gap: 4 }}>
              {Array.from({ length: calendarCells.length / 7 }).map((_, rowIdx) => (
                <View key={rowIdx} style={{ flexDirection: 'row', gap: 4 }}>
                  {calendarCells.slice(rowIdx * 7, rowIdx * 7 + 7).map((cell, cIdx) => {
                    if (!cell.day || !cell.ymd) {
                      return <View key={`empty-${cIdx}`} style={{ flex: 1, height: 38 }} />;
                    }
                    const disabled = isDisabledYmd(cell.ymd);
                    const isSelected = value === cell.ymd;
                    const isToday = cell.ymd === todayYmd;
                    return (
                      <Pressable
                        key={cell.ymd}
                        disabled={disabled}
                        onPress={() => {
                          onChange(cell.ymd!);
                          setOpen(false);
                        }}
                        style={{
                          flex: 1,
                          height: 38,
                          borderRadius: 8,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: isSelected
                            ? '#0d9488'
                            : isToday
                            ? 'rgba(45, 212, 191, 0.12)'
                            : '#1e293b',
                          borderWidth: isToday && !isSelected ? 1 : 0,
                          borderColor: '#2dd4bf',
                          opacity: disabled ? 0.3 : 1,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: isSelected || isToday ? '800' : '600',
                            color: isSelected ? '#ffffff' : disabled ? '#475569' : '#f8fafc',
                          }}
                        >
                          {cell.day}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>
        </View>
      </RNModal>
    </>
  );
};

interface TimePickerFieldProps {
  value: string;
  onChange: (hm24: string) => void;
  onQuickPreset?: (ymd: string, hm24: string) => void;
  placeholder?: string;
  hasError?: boolean;
  showFuturePresets?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
}

export const TimePickerField: React.FC<TimePickerFieldProps> = ({
  value,
  onChange,
  onQuickPreset,
  placeholder = 'Select time',
  hasError = false,
  showFuturePresets = true,
  compact = false,
  accessibilityLabel = 'Select Time',
}) => {
  const [open, setOpen] = useState(false);

  const getInitialParts = () => {
    const parsed = parseHm(value);
    if (parsed) return parsed;
    const base = new Date(Date.now() + (showFuturePresets ? 30 * 60 * 1000 : 0));
    const h = base.getHours();
    return {
      hour12: h % 12 === 0 ? 12 : h % 12,
      minute: showFuturePresets ? base.getMinutes() : base.getMinutes(),
      period: (h >= 12 ? 'PM' : 'AM') as 'AM' | 'PM',
    };
  };

  const [hour12, setHour12] = useState(() => getInitialParts().hour12);
  const [minute, setMinute] = useState(() => getInitialParts().minute);
  const [period, setPeriod] = useState<'AM' | 'PM'>(() => getInitialParts().period);

  useEffect(() => {
    if (open) {
      const p = getInitialParts();
      setHour12(p.hour12);
      setMinute(p.minute);
      setPeriod(p.period);
    }
  }, [open, value]);

  const to24String = (h12: number, min: number, per: 'AM' | 'PM') => {
    let h24 = h12 % 12;
    if (per === 'PM') h24 += 12;
    return `${String(h24).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };

  const applyRelativePreset = (minsAhead: number) => {
    const d = new Date(Date.now() + minsAhead * 60 * 1000);
    const ymd = toYmd(d);
    const hm = toHm24(d);
    if (onQuickPreset) {
      onQuickPreset(ymd, hm);
    } else {
      onChange(hm);
    }
    setOpen(false);
  };

  const handleConfirm = () => {
    onChange(to24String(hour12, minute, period));
    setOpen(false);
  };

  const adjustMinute = (delta: number) => {
    setMinute((m) => (m + delta + 60) % 60);
  };

  const display = formatReadableTime(value);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityLabel={accessibilityLabel}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: compact ? '#090d16' : '#1e293b',
          borderWidth: 1,
          borderColor: hasError ? '#ef4444' : display ? '#0d9488' : '#334155',
          borderRadius: 8,
          paddingHorizontal: 12,
          paddingVertical: compact ? 8 : 11,
          minHeight: compact ? 38 : 44,
        }}
      >
        <Text
          style={{
            fontSize: compact ? 13 : 14,
            fontWeight: display ? '600' : '400',
            color: display ? '#f8fafc' : '#64748b',
          }}
        >
          {display || placeholder}
        </Text>
        <Clock size={16} color={display ? '#2dd4bf' : '#94a3b8'} />
      </Pressable>

      <RNModal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.78)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
          }}
        >
          <Pressable
            onPress={() => setOpen(false)}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <View
            style={{
              width: '100%',
              maxWidth: 380,
              maxHeight: '90%',
              backgroundColor: '#0f172a',
              borderRadius: 16,
              borderWidth: 1,
              borderColor: '#334155',
              padding: 16,
              gap: 14,
            }}
          >
            {/* Header */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Clock size={18} color="#2dd4bf" />
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#f8fafc' }}>
                  Select Time
                </Text>
              </View>
              <Pressable
                onPress={() => setOpen(false)}
                style={{ padding: 6, borderRadius: 6, backgroundColor: '#1e293b' }}
              >
                <X size={15} color="#94a3b8" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
              {/* Live Time Preview + Fine Minute Steppers */}
              <View
                style={{
                  backgroundColor: '#090d16',
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: '#1e293b',
                  padding: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <View>
                  <Text style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase', fontWeight: '700' }}>
                    Selected Time
                  </Text>
                  <Text style={{ fontSize: 24, fontWeight: '800', color: '#2dd4bf', fontFamily: 'monospace' }}>
                    {String(hour12).padStart(2, '0')}:{String(minute).padStart(2, '0')} {period}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Pressable
                    onPress={() => adjustMinute(-1)}
                    style={{ padding: 8, borderRadius: 8, backgroundColor: '#1e293b', borderWidth: 1, borderColor: '#334155' }}
                  >
                    <Minus size={14} color="#e2e8f0" />
                  </Pressable>
                  <Text style={{ fontSize: 11, color: '#94a3b8', fontWeight: '700' }}>1m</Text>
                  <Pressable
                    onPress={() => adjustMinute(1)}
                    style={{ padding: 8, borderRadius: 8, backgroundColor: '#1e293b', borderWidth: 1, borderColor: '#334155' }}
                  >
                    <Plus size={14} color="#e2e8f0" />
                  </Pressable>
                </View>
              </View>

              {/* Quick Future Presets */}
              {showFuturePresets && (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#94a3b8', textTransform: 'uppercase' }}>
                    Quick Shortcuts
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { label: '+15 min', mins: 15 },
                      { label: '+30 min', mins: 30 },
                      { label: '+1 hour', mins: 60 },
                      { label: '+2 hours', mins: 120 },
                    ].map((p) => (
                      <Pressable
                        key={p.label}
                        onPress={() => applyRelativePreset(p.mins)}
                        style={{
                          paddingVertical: 6,
                          paddingHorizontal: 10,
                          borderRadius: 8,
                          backgroundColor: '#1e293b',
                          borderWidth: 1,
                          borderColor: '#334155',
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#fbbf24' }}>{p.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}

              {/* AM / PM */}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['AM', 'PM'] as const).map((mer) => {
                  const active = period === mer;
                  return (
                    <Pressable
                      key={mer}
                      onPress={() => setPeriod(mer)}
                      style={{
                        flex: 1,
                        paddingVertical: 9,
                        borderRadius: 8,
                        alignItems: 'center',
                        backgroundColor: active ? '#0d9488' : '#1e293b',
                        borderWidth: 1,
                        borderColor: active ? '#2dd4bf' : '#334155',
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '800', color: active ? '#ffffff' : '#94a3b8' }}>
                        {mer}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Hour Picker */}
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#94a3b8', textTransform: 'uppercase' }}>
                  Hour
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => {
                    const active = hour12 === h;
                    return (
                      <Pressable
                        key={h}
                        onPress={() => setHour12(h)}
                        style={{
                          width: '23%',
                          paddingVertical: 8,
                          borderRadius: 8,
                          alignItems: 'center',
                          backgroundColor: active ? '#0d9488' : '#1e293b',
                          borderWidth: 1,
                          borderColor: active ? '#2dd4bf' : '#334155',
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '700', color: active ? '#ffffff' : '#e2e8f0' }}>
                          {h}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Minute Picker (5-min steps + exact 1-min steppers above) */}
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#94a3b8', textTransform: 'uppercase' }}>
                  Minute (or use +/- 1m above)
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((m) => {
                    const active = minute === m;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => setMinute(m)}
                        style={{
                          width: '23%',
                          paddingVertical: 8,
                          borderRadius: 8,
                          alignItems: 'center',
                          backgroundColor: active ? '#0d9488' : '#1e293b',
                          borderWidth: 1,
                          borderColor: active ? '#2dd4bf' : '#334155',
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '700', color: active ? '#ffffff' : '#e2e8f0' }}>
                          :{String(m).padStart(2, '0')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            {/* Footer */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <Pressable
                onPress={() => setOpen(false)}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 8,
                  alignItems: 'center',
                  backgroundColor: '#1e293b',
                  borderWidth: 1,
                  borderColor: '#334155',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#cbd5e1' }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleConfirm}
                style={{
                  flex: 1.5,
                  paddingVertical: 11,
                  borderRadius: 8,
                  alignItems: 'center',
                  backgroundColor: '#0d9488',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#ffffff' }}>Set Time</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </RNModal>
    </>
  );
};
