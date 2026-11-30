import React, { useState, useMemo } from 'react';
import { BarChart3, ChevronUp, ChevronDown, CheckCircle2, Users } from 'lucide-react';

export default function GradeAnalyticsPanel({
  filteredSubmissions = [],
  allSubmissions = [],
  users = [],
  exams = [],
  selectedClass = '',
  selectedSubject = 'ALL',
  kkm = 75,
}) {
  const [showCharts, setShowCharts] = useState(true);

  const safeKkm = Math.min(100, Math.max(0, Number(kkm) || 0));

  // 1. Statistik Ringkas Kelas & Mapel Terpilih
  const summary = useMemo(() => {
    if (filteredSubmissions.length === 0) {
      return {
        count: 0,
        avg: 0,
        highest: 0,
        lowest: 0,
        passedCount: 0,
        passRate: 0,
      };
    }

    const scores = filteredSubmissions.map((s) => Number(s.total_score) || 0);
    const total = scores.reduce((acc, v) => acc + v, 0);
    const avg = Number((total / scores.length).toFixed(1));
    const highest = Math.max(...scores);
    const lowest = Math.min(...scores);
    const passedCount = scores.filter((sc) => sc >= safeKkm).length;
    const passRate = Math.round((passedCount / scores.length) * 100);

    return {
      count: scores.length,
      avg,
      highest,
      lowest,
      passedCount,
      passRate,
    };
  }, [filteredSubmissions, safeKkm]);

  // 2. Data Grafik Kiri: Sebaran Rentang Nilai (Histogram 5 Kategori)
  const distributionBuckets = useMemo(() => {
    const buckets = [
      { label: '85 – 100', desc: 'Sangat Baik', min: 85, max: 100, count: 0, barColor: 'bg-emerald-500', badgeColor: 'text-emerald-700 bg-emerald-50' },
      { label: '75 – 84', desc: 'Baik / Tuntas', min: 75, max: 84.999, count: 0, barColor: 'bg-sky-500', badgeColor: 'text-sky-700 bg-sky-50' },
      { label: '65 – 74', desc: 'Cukup', min: 65, max: 74.999, count: 0, barColor: 'bg-amber-400', badgeColor: 'text-amber-800 bg-amber-50' },
      { label: '50 – 64', desc: 'Kurang', min: 50, max: 64.999, count: 0, barColor: 'bg-orange-500', badgeColor: 'text-orange-700 bg-orange-50' },
      { label: '0 – 49', desc: 'Perlu Bimbingan', min: 0, max: 49.999, count: 0, barColor: 'bg-rose-500', badgeColor: 'text-rose-700 bg-rose-50' },
    ];

    filteredSubmissions.forEach((sub) => {
      const sc = Number(sub.total_score) || 0;
      const target = buckets.find((b) => sc >= b.min && sc <= b.max);
      if (target) target.count += 1;
    });

    const maxCount = Math.max(...buckets.map((b) => b.count), 1);
    const totalCount = filteredSubmissions.length || 1;

    return buckets.map((b) => ({
      ...b,
      pctOfTotal: filteredSubmissions.length > 0 ? Math.round((b.count / totalCount) * 100) : 0,
      barWidthPct: filteredSubmissions.length > 0 ? Math.round((b.count / maxCount) * 100) : 0,
    }));
  }, [filteredSubmissions]);

  // 3. Data Grafik Kanan: Perbandingan Rata-Rata Antar Kelas (pada mapel yang sama / semua mapel)
  const classComparison = useMemo(() => {
    const classMap = new Map();

    allSubmissions.forEach((sub) => {
      const stu = users.find((u) => String(u.id) === String(sub.student_id));
      const ex = exams.find((e) => String(e.id) === String(sub.exam_id));
      const cls = String(stu?.class_name || '').trim().toUpperCase();
      if (!cls) return;
      if (selectedSubject !== 'ALL' && ex?.subject !== selectedSubject) return;

      if (!classMap.has(cls)) {
        classMap.set(cls, { className: cls, totalScore: 0, count: 0 });
      }
      const entry = classMap.get(cls);
      entry.totalScore += Number(sub.total_score) || 0;
      entry.count += 1;
    });

    return Array.from(classMap.values())
      .map((item) => {
        const avg = Number((item.totalScore / item.count).toFixed(1));
        return {
          className: item.className,
          count: item.count,
          avg,
          isAboveKkm: avg >= safeKkm,
          isCurrentClass: item.className === String(selectedClass || '').trim().toUpperCase(),
        };
      })
      .sort((a, b) => a.className.localeCompare(b.className));
  }, [allSubmissions, users, exams, selectedSubject, selectedClass, safeKkm]);

  if (filteredSubmissions.length === 0) return null;

  return (
    <div className="space-y-3">
      {/* 4 Kartu Ringkasan Statistik */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase block">Rata-Rata Nilai</span>
          <span className="text-2xl font-extrabold text-indigo-700 mt-0.5 block">{summary.avg}</span>
          <span className="text-[11px] text-slate-400">Dari {summary.count} lembar nilai</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase block">Nilai Tertinggi</span>
          <span className="text-2xl font-extrabold text-emerald-700 mt-0.5 block">{summary.highest}</span>
          <span className="text-[11px] text-slate-400">Skor puncak kelas</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase block">Nilai Terendah</span>
          <span className="text-2xl font-extrabold text-amber-700 mt-0.5 block">{summary.lowest}</span>
          <span className="text-[11px] text-slate-400">Perlu perhatian khusus</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-sky-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-sky-600" />
            <span>Ketuntasan (KKM {safeKkm})</span>
          </span>
          <span className="text-2xl font-extrabold text-sky-700 mt-0.5 block">{summary.passRate}%</span>
          <span className="text-[11px] text-slate-400">
            {summary.passedCount} dari {summary.count} Tuntas
          </span>
        </div>
      </div>

      {/* Panel Grafik Minimalis dengan Tombol Buka / Tutup */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 text-xs sm:text-sm">
                Grafik Sebaran Nilai & Perbandingan Antar Kelas
              </h3>
              <p className="text-[11px] text-slate-500">
                Kelas <b>{selectedClass}</b> •{' '}
                {selectedSubject === 'ALL' ? 'Semua Mata Pelajaran' : `Mapel ${selectedSubject}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowCharts((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-slate-700 hover:text-indigo-700 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <span>{showCharts ? 'Sembunyikan Grafik' : 'Tampilkan Grafik Statistik'}</span>
            {showCharts ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {showCharts && (
          <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* KOLOM KIRI: GRAFIK SEBARAN RENTANG NILAI */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  1. Distribusi Sebaran Nilai ({selectedClass})
                </h4>
                <span className="text-[11px] text-slate-400 font-semibold">Total {summary.count} data</span>
              </div>

              <div className="space-y-2.5 bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80">
                {distributionBuckets.map((b) => (
                  <div key={b.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-extrabold text-slate-800 w-16">{b.label}</span>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${b.badgeColor}`}>
                          {b.desc}
                        </span>
                      </div>
                      <span className="font-bold text-slate-700">
                        {b.count} <span className="text-slate-400 font-normal">({b.pctOfTotal}%)</span>
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${b.barColor}`}
                        style={{ width: `${b.barWidthPct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* KOLOM KANAN: GRAFIK PERBANDINGAN RATA-RATA ANTAR KELAS */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  2. Perbandingan Rata-Rata Kelas
                </h4>
                <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                  Garis KKM: {safeKkm}
                </span>
              </div>

              <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80 space-y-2.5 max-h-64 overflow-y-auto">
                {classComparison.map((cls) => (
                  <div
                    key={cls.className}
                    className={`p-2 rounded-lg transition ${
                      cls.isCurrentClass ? 'bg-indigo-50/90 border border-indigo-200' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-slate-800">{cls.className}</span>
                        {cls.isCurrentClass && (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 bg-indigo-600 text-white rounded">
                            Aktif
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400 inline-flex items-center gap-0.5">
                          <Users className="w-3 h-3" /> {cls.count}
                        </span>
                      </div>
                      <span
                        className={`font-extrabold ${
                          cls.isAboveKkm ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {cls.avg}
                      </span>
                    </div>

                    {/* Progress bar dengan garis batas KKM vertikal */}
                    <div className="relative w-full h-2.5 bg-slate-200/90 rounded-full overflow-visible">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          cls.isAboveKkm ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                        style={{ width: `${Math.min(100, cls.avg)}%` }}
                      />
                      {safeKkm > 0 && safeKkm < 100 && (
                        <div
                          title={`Batas KKM: ${safeKkm}`}
                          className="absolute -top-1 -bottom-1 w-0.5 bg-slate-800 z-10"
                          style={{ left: `${safeKkm}%` }}
                        />
                      )}
                    </div>
                  </div>
                ))}

                {classComparison.length === 0 && (
                  <p className="text-center py-6 text-xs text-slate-400">
                    Belum ada data kelas pembanding pada mata pelajaran ini.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
