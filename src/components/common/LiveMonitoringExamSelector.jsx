import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, Filter, Calendar, UserCheck, BookOpen, ChevronDown, Check, X } from 'lucide-react';

export default function LiveMonitoringExamSelector({
  exams = [],
  schedules = [],
  users = [],
  currentUser,
  selectedExamId,
  onSelectExam,
}) {
  const isAdmin = String(currentUser?.role || '').trim().toLowerCase() === 'admin';

  const [scopeFilter, setScopeFilter] = useState('all'); // 'all' | 'mine'
  const [onlyToday, setOnlyToday] = useState(false);
  const [classFilter, setClassFilter] = useState(''); // Wajib pilih kelas dulu!
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const dropdownRef = useRef(null);

  useEffect(() => {
    if (!currentUser) return;
    if (!isAdmin) {
      setOnlyToday(true);
    }
  }, [currentUser, isAdmin]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const teacherNameMap = useMemo(() => {
    const map = {};
    (users || []).forEach((u) => {
      map[u.id] = u.name;
    });
    return map;
  }, [users]);

  const todayStr = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  const todayExamIds = useMemo(() => {
    const ids = new Set();
    const todaySlots = [];

    (schedules || []).forEach((s) => {
      if (s.exam_date !== todayStr) return;

      if (s.exam_id) {
        ids.add(String(s.exam_id));
      }

      if (Array.isArray(s.slots)) {
        s.slots.forEach((slot) => {
          if (slot.exam_id) {
            ids.add(String(slot.exam_id));
          }
          todaySlots.push({
            subject: String(slot.subject || '').trim().toLowerCase(),
            className: String(slot.class_name || slot.target_class || '').trim().toUpperCase(),
          });
        });
      }
    });

    if (todaySlots.length > 0) {
      (exams || []).forEach((ex) => {
        const exSubj = String(ex.subject || '').trim().toLowerCase();
        const exClass = String(ex.target_class || '').trim().toUpperCase();
        const exClassTokens = exClass.split(/[,;/\s]+/).filter(Boolean);

        const matched = todaySlots.some((ts) => {
          if (!ts.subject || ts.subject !== exSubj) return false;
          if (!ts.className) return true;
          return exClass === ts.className || exClassTokens.includes(ts.className);
        });

        if (matched) {
          ids.add(String(ex.id));
        }
      });
    }

    return ids;
  }, [schedules, exams, todayStr]);

  const enforceToday = currentUser ? (!isAdmin || onlyToday) : false;

  const availableClasses = useMemo(() => {
    const set = new Set();
    (exams || []).forEach((ex) => {
      if (scopeFilter === 'mine' && currentUser?.id && String(ex.teacher_id) !== String(currentUser.id)) return;
      if (enforceToday && !todayExamIds.has(String(ex.id))) return;
      const raw = String(ex.target_class || '').trim().toUpperCase();
      if (!raw) return;
      raw.split(/[,;/]+/).forEach((part) => {
        const clean = part.trim();
        if (clean) set.add(clean);
      });
    });
    return Array.from(set).sort();
  }, [exams, scopeFilter, currentUser, enforceToday, todayExamIds]);

  // Reset classFilter jika kelas terpilih tidak ada di daftar kelas aktif saat ganti filter
  useEffect(() => {
    if (classFilter && !availableClasses.includes(classFilter)) {
      setClassFilter('');
    }
  }, [availableClasses, classFilter]);

  const filteredExams = useMemo(() => {
    // Wajib pilih kelas terlebih dahulu sebelum memunculkan paket ujian
    if (!classFilter) return [];

    const kw = searchQuery.trim().toLowerCase();

    return (exams || []).filter((ex) => {
      if (scopeFilter === 'mine' && currentUser?.id && String(ex.teacher_id) !== String(currentUser.id)) {
        return false;
      }

      if (enforceToday && !todayExamIds.has(String(ex.id))) {
        return false;
      }

      const target = String(ex.target_class || '').toUpperCase();
      const classTokens = target.split(/[,;/\s]+/).filter(Boolean);
      if (!classTokens.includes(classFilter) && target !== classFilter) {
        return false;
      }

      if (kw) {
        const teacherName = (teacherNameMap[ex.teacher_id] || '').toLowerCase();
        const subject = String(ex.subject || '').toLowerCase();
        const title = String(ex.title || '').toLowerCase();
        if (
          !subject.includes(kw) &&
          !title.includes(kw) &&
          !teacherName.includes(kw)
        ) {
          return false;
        }
      }

      return true;
    });
  }, [exams, scopeFilter, currentUser, enforceToday, todayExamIds, classFilter, searchQuery, teacherNameMap]);

  // Sinkronisasi aman anti-loop
  useEffect(() => {
    if (!onSelectExam) return;
    if (!classFilter || filteredExams.length === 0) {
      if (selectedExamId !== '__NONE__') {
        onSelectExam('__NONE__');
      }
      return;
    }

    const isCurrentStillValid = filteredExams.some(
      (ex) => String(ex.id) === String(selectedExamId)
    );

    if (!isCurrentStillValid) {
      onSelectExam(filteredExams[0].id);
    }
  }, [classFilter, filteredExams, selectedExamId, onSelectExam]);

  const selectedExam = useMemo(
    () => filteredExams.find((ex) => String(ex.id) === String(selectedExamId)) || null,
    [filteredExams, selectedExamId]
  );

  return (
    <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
      {/* Baris 1: Toggle Hak Akses Pengawas & Filter Jadwal Hari Ini */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setScopeFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
              scopeFilter === 'all'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Semua Mapel (Mode Pengawas)</span>
          </button>

          <button
            type="button"
            onClick={() => setScopeFilter('mine')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
              scopeFilter === 'mine'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Hanya Soal Saya</span>
          </button>
        </div>

        {isAdmin ? (
          <button
            type="button"
            onClick={() => setOnlyToday((prev) => !prev)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition ${
              onlyToday
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{onlyToday ? '✓ Jadwal Hari Ini Saja' : 'Tampilkan Semua Jadwal'}</span>
          </button>
        ) : (
          <div className="px-3 py-1.5 rounded-xl text-xs font-bold border bg-emerald-50 border-emerald-200 text-emerald-800 inline-flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            <span>Jadwal Ujian Hari Ini</span>
          </div>
        )}
      </div>

      {/* Baris 2: Pilih Kelas (Wajib) + Pilih Mapel */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-4 relative">
          <div
            className={`flex items-center gap-1.5 border rounded-xl px-3 py-2.5 transition ${
              !classFilter
                ? 'bg-amber-50/70 border-amber-400 ring-2 ring-amber-200'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <Filter className={`w-4 h-4 shrink-0 ${!classFilter ? 'text-amber-600' : 'text-slate-400'}`} />
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setSearchQuery('');
              }}
              className="w-full bg-transparent text-xs sm:text-sm font-bold text-slate-800 outline-none"
            >
              <option value="">-- Pilih Kelas Terlebih Dahulu --</option>
              {availableClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="sm:col-span-8 relative" ref={dropdownRef}>
          <button
            type="button"
            disabled={!classFilter}
            onClick={() => setDropdownOpen((prev) => !prev)}
            className={`w-full flex items-center justify-between gap-2 border rounded-xl px-3.5 py-2.5 text-left transition ${
              !classFilter
                ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                : 'bg-slate-50 hover:bg-slate-100/80 border-slate-300'
            }`}
          >
            <div className="min-w-0 flex-1">
              {!classFilter ? (
                <span className="text-xs sm:text-sm text-slate-400 font-medium">
                  Silakan klik & pilih kelas di samping terlebih dahulu...
                </span>
              ) : selectedExam ? (
                <div className="truncate">
                  <span className="text-xs font-extrabold text-indigo-700 uppercase mr-1.5">
                    [{selectedExam.target_class || '-'}]
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-800">
                    {selectedExam.subject || selectedExam.title}
                  </span>
                  <span className="text-xs text-slate-500 ml-1.5">
                    — {selectedExam.title}
                  </span>
                  <span className="ml-2 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                    {filteredExams.length} mapel
                  </span>
                </div>
              ) : (
                <span className="text-xs sm:text-sm text-slate-500 font-medium">
                  {filteredExams.length === 0
                    ? `Belum ada paket ujian untuk Kelas ${classFilter}`
                    : `Pilih Mata Pelajaran / Paket Ujian (${filteredExams.length} tersedia)...`}
                </span>
              )}
            </div>
            <ChevronDown
              className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                dropdownOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {dropdownOpen && classFilter && (
            <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-40 overflow-hidden">
              <div className="p-2.5 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Ketik nama mapel, judul ujian, atau nama guru..."
                  className="w-full bg-transparent text-xs sm:text-sm text-slate-800 outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                {filteredExams.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    Tidak ada paket ujian yang cocok dengan filter ini.
                  </div>
                ) : (
                  filteredExams.map((ex) => {
                    const isSelected = String(ex.id) === String(selectedExamId);
                    const isToday = todayExamIds.has(String(ex.id));
                    const teacherName = teacherNameMap[ex.teacher_id] || 'Guru';

                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => {
                          onSelectExam(ex.id);
                          setDropdownOpen(false);
                        }}
                        className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition ${
                          isSelected ? 'bg-indigo-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[11px] font-extrabold">
                              {ex.target_class || 'Semua Kelas'}
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-slate-800 truncate">
                              {ex.subject || 'Mata Pelajaran'}
                            </span>
                            {isToday && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                                Hari Ini
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 truncate">
                            {ex.title} • Pembuat: <b className="text-slate-600">{teacherName}</b>
                          </p>
                        </div>

                        {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
