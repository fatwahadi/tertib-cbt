import React, { useState, useEffect, useCallback } from 'react';
import { Activity, RefreshCw, PlusCircle, WifiOff, RotateCcw, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import LiveMonitoringExamSelector from '../common/LiveMonitoringExamSelector';

export default function LiveMonitoringPanel({
  exams = [],
  schedules = [],
  users = [],
  submissions = [],
  currentUser,
  refreshData,
  showToast,
}) {
  const [selectedExamId, setSelectedExamId] = useState('__NONE__');
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(10);
  const [updatingTimeId, setUpdatingTimeId] = useState(null);

  const activeExam =
    selectedExamId && selectedExamId !== '__NONE__'
      ? exams.find((e) => String(e.id) === String(selectedExamId))
      : null;

  const fetchSessions = useCallback(async () => {
    if (!selectedExamId || selectedExamId === '__NONE__') {
      setSessions([]);
      return;
    }
    setLoadingSessions(true);
    try {
      const { data, error } = await supabase
        .from('exam_sessions')
        .select(
          'id, exam_id, student_id, student_name, class_name, answered_count, total_questions, remaining_seconds, extra_minutes, status, last_active, started_at'
        )
        .eq('exam_id', selectedExamId);

      if (!error && data) {
        const latestByStudent = {};
        data.forEach((row) => {
          const key = String(row.student_id);
          const prev = latestByStudent[key];
          if (!prev || new Date(row.last_active || 0) >= new Date(prev.last_active || 0)) {
            latestByStudent[key] = row;
          }
        });
        setSessions(Object.values(latestByStudent));
      }
    } catch (err) {
      console.error('Gagal mengambil sesi live:', err);
    } finally {
      setLoadingSessions(false);
    }
  }, [selectedExamId]);

  useEffect(() => {
    if (!selectedExamId || selectedExamId === '__NONE__') {
      setSessions([]);
      return;
    }
    fetchSessions();
    const interval = setInterval(() => {
      fetchSessions();
    }, 8000);
    return () => clearInterval(interval);
  }, [fetchSessions, selectedExamId]);

  const targetStudents = activeExam
    ? users
        .filter(
          (u) =>
            u.role === 'siswa' &&
            String(u.class_name || '').trim().toUpperCase() ===
              String(activeExam.target_class || '').trim().toUpperCase()
        )
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    : [];

  const examSubmissions = activeExam
    ? submissions.filter((s) => String(s.exam_id) === String(selectedExamId))
    : [];

  const handleAddTimeStudent = async (stu, minutesToAdd) => {
    if (!activeExam || !minutesToAdd || Number(minutesToAdd) <= 0) return;
    const mins = Number(minutesToAdd);
    setUpdatingTimeId(stu.id);

    try {
      const existingSession = sessions.find((s) => String(s.student_id) === String(stu.id));
      if (existingSession) {
        const nextExtra = (Number(existingSession.extra_minutes) || 0) + mins;
        const nextRemaining = (Number(existingSession.remaining_seconds) || 0) + mins * 60;
        const { error } = await supabase
          .from('exam_sessions')
          .update({
            extra_minutes: nextExtra,
            remaining_seconds: nextRemaining,
          })
          .eq('id', existingSession.id);

        if (error) {
          showToast(`Gagal menambah waktu: ${error.message}`, 'error');
        } else {
          showToast(`+${mins} menit berhasil ditambahkan untuk ${stu.name}!`);
          fetchSessions();
        }
      } else {
        const baseSecs = (Number(activeExam.duration_minutes) || 60) * 60 + mins * 60;
        const { error } = await supabase.from('exam_sessions').insert([
          {
            exam_id: activeExam.id,
            student_id: stu.id,
            student_name: stu.name,
            class_name: stu.class_name,
            answers: {},
            answered_count: 0,
            total_questions: activeExam.questions?.length || 0,
            remaining_seconds: baseSecs,
            extra_minutes: mins,
            status: 'working',
            last_active: new Date().toISOString(),
          },
        ]);

        if (error) {
          showToast(`Gagal menyiapkan tambahan waktu: ${error.message}`, 'error');
        } else {
          showToast(`+${mins} menit disiapkan untuk ${stu.name}!`);
          fetchSessions();
        }
      }
    } finally {
      setUpdatingTimeId(null);
    }
  };

  const handleAddTimeAllWorking = async (minutesToAdd) => {
    if (!activeExam || !minutesToAdd || Number(minutesToAdd) <= 0) return;
    const mins = Number(minutesToAdd);
    const workingSessions = sessions.filter((s) => s.status === 'working');
    if (workingSessions.length === 0) {
      showToast('Tidak ada siswa yang berstatus sedang mengerjakan saat ini.', 'error');
      return;
    }
    if (
      !window.confirm(
        `Tambahkan +${mins} menit untuk seluruh ${workingSessions.length} siswa yang sedang mengerjakan ujian ini?`
      )
    ) {
      return;
    }

    setUpdatingTimeId('ALL');
    try {
      await Promise.all(
        workingSessions.map((sess) =>
          supabase
            .from('exam_sessions')
            .update({
              extra_minutes: (Number(sess.extra_minutes) || 0) + mins,
              remaining_seconds: (Number(sess.remaining_seconds) || 0) + mins * 60,
            })
            .eq('id', sess.id)
        )
      );
      showToast(`+${mins} menit berhasil ditambahkan ke ${workingSessions.length} peserta aktif!`);
      fetchSessions();
    } catch (err) {
      showToast('Terjadi kesalahan saat menambah waktu massal.', 'error');
    } finally {
      setUpdatingTimeId(null);
    }
  };

  const handleResetStudentSession = async (stu) => {
    if (!activeExam) return;
    if (
      !window.confirm(
        `Reset data sesi live / auto-save milik "${stu.name}"?\nGunakan ini hanya jika siswa diminta mengulang dari awal.`
      )
    ) {
      return;
    }
    const { error } = await supabase
      .from('exam_sessions')
      .delete()
      .eq('exam_id', activeExam.id)
      .eq('student_id', stu.id);

    if (!error) {
      showToast(`Sesi auto-save ${stu.name} berhasil direset.`);
      fetchSessions();
    }
  };

  const formatSec = (sec) => {
    if (sec === null || sec === undefined) return '-';
    const safe = Math.max(0, Number(sec));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (exams.length === 0) {
    return (
      <div className="bg-white p-10 rounded-2xl border border-dashed border-slate-300 text-center text-slate-400 text-sm">
        Belum ada paket ujian yang tersedia untuk dipantau.
      </div>
    );
  }

  let workingCount = 0;
  let idleCount = 0;
  let submittedCount = 0;
  let notStartedCount = 0;

  targetStudents.forEach((stu) => {
    const sub = examSubmissions.find((s) => String(s.student_id) === String(stu.id));
    const sess = sessions.find((s) => String(s.student_id) === String(stu.id));
    const isFinished = sub && !(sub.status === 'terminated' && sub.allow_retake);

    if (isFinished) {
      submittedCount += 1;
    } else if (sess) {
      const diffSec = (Date.now() - new Date(sess.last_active || 0).getTime()) / 1000;
      if (diffSec <= 110) workingCount += 1;
      else idleCount += 1;
    } else {
      notStartedCount += 1;
    }
  });

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-slate-800 text-base">Live Monitoring & Tambahan Waktu</h2>
                {activeExam && (
                  <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 text-[10px] font-extrabold rounded-full uppercase animate-pulse">
                    LIVE 8s
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Pilih kelas terlebih dahulu untuk memuat status pengerjaan siswa secara real-time.
              </p>
            </div>
          </div>

          {activeExam && (
            <div className="flex flex-wrap items-center gap-2">
              {activeExam?.token && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">
                  Token: <span className="font-mono font-extrabold tracking-wider">{activeExam.token}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  fetchSessions();
                  if (refreshData) refreshData();
                }}
                className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition"
              >
                <RefreshCw className={`w-4 h-4 ${loadingSessions ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </div>
          )}
        </div>

        <LiveMonitoringExamSelector
          exams={exams}
          schedules={schedules}
          users={users}
          currentUser={currentUser}
          selectedExamId={selectedExamId}
          onSelectExam={(id) => setSelectedExamId(id)}
        />

        {activeExam && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="text-[11px] font-bold text-emerald-700 block">🟢 Sedang Mengerjakan</span>
                <span className="text-xl font-extrabold text-emerald-900">{workingCount} Siswa</span>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <span className="text-[11px] font-bold text-amber-700 block">🟡 Sinyal Terputus / Diam</span>
                <span className="text-xl font-extrabold text-amber-900">{idleCount} Siswa</span>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                <span className="text-[11px] font-bold text-indigo-700 block">✅ Sudah Selesai</span>
                <span className="text-xl font-extrabold text-indigo-900">{submittedCount} Siswa</span>
              </div>
              <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                <span className="text-[11px] font-bold text-slate-600 block">⚪ Belum Masuk</span>
                <span className="text-xl font-extrabold text-slate-800">{notStartedCount} Siswa</span>
              </div>
            </div>

            <div className="bg-indigo-50/70 border border-indigo-200 p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-indigo-950">
                <span className="font-bold block">⏱️ Tambahan Waktu Massal (Seluruh Peserta Aktif):</span>
                <span className="text-indigo-700">
                  Menambah menit sekaligus untuk semua siswa yang sedang mengerjakan ujian ini.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {[5, 10, 15].map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={updatingTimeId === 'ALL'}
                    onClick={() => handleAddTimeAllWorking(m)}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1 transition"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>+{m} Menit Semua</span>
                  </button>
                ))}
                <div className="flex items-center gap-1 bg-white border border-indigo-300 rounded-lg px-2 py-1">
                  <input
                    type="number"
                    min="1"
                    max="120"
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(e.target.value)}
                    className="w-12 text-xs font-bold text-center outline-none"
                  />
                  <button
                    type="button"
                    disabled={updatingTimeId === 'ALL'}
                    onClick={() => handleAddTimeAllWorking(customMinutes)}
                    className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold rounded"
                  >
                    +Menit
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {!activeExam ? (
        <div className="bg-white p-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-slate-800 text-sm sm:text-base">
            Silakan Pilih Kelas Terlebih Dahulu
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Klik kotak dropdown <strong>"-- Pilih Kelas Terlebih Dahulu --"</strong> di atas untuk memilih kelas dan mata pelajaran yang ingin dipantau.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 w-10 text-center">No</th>
                  <th className="px-4 py-3">Peserta ({activeExam?.target_class})</th>
                  <th className="px-4 py-3">Status Live</th>
                  <th className="px-4 py-3">Progres Jawaban</th>
                  <th className="px-4 py-3">Sisa Waktu</th>
                  <th className="px-4 py-3 text-right">Tambah Waktu / Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {targetStudents.map((stu, idx) => {
                  const sub = examSubmissions.find((s) => String(s.student_id) === String(stu.id));
                  const sess = sessions.find((s) => String(s.student_id) === String(stu.id));
                  const totalQ = activeExam?.questions?.length || sess?.total_questions || 0;
                  const answeredQ = sess?.answered_count || 0;
                  const pct = totalQ > 0 ? Math.min(100, Math.round((answeredQ / totalQ) * 100)) : 0;

                  const isFinished = sub && !(sub.status === 'terminated' && sub.allow_retake);
                  let liveBadge = (
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600">
                      ⚪ Belum Masuk
                    </span>
                  );

                  if (isFinished) {
                    liveBadge =
                      sub.status === 'terminated' ? (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
                          ⛔ Dihentikan (Nilai: {sub.total_score})
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700">
                          ✅ Selesai (Nilai: {sub.total_score})
                        </span>
                      );
                  } else if (sess) {
                    const diffSec = Math.max(
                      0,
                      Math.round((Date.now() - new Date(sess.last_active || 0).getTime()) / 1000)
                    );
                    if (diffSec <= 110) {
                      liveBadge = (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                          Aktif ({diffSec}d lalu)
                        </span>
                      );
                    } else {
                      const minsAgo = Math.floor(diffSec / 60);
                      liveBadge = (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 inline-flex items-center gap-1">
                          <WifiOff className="w-3 h-3" />
                          Terputus ({minsAgo > 0 ? `${minsAgo}m` : `${diffSec}d`} lalu)
                        </span>
                      );
                    }
                  }

                  return (
                    <tr key={stu.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-center font-bold text-slate-500">{idx + 1}</td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-800">{stu.name}</p>
                        <p className="text-[11px] text-slate-500 font-mono">@{stu.username}</p>
                      </td>
                      <td className="px-4 py-3">{liveBadge}</td>
                      <td className="px-4 py-3 min-w-[140px]">
                        {isFinished ? (
                          <span className="text-xs font-semibold text-slate-500">Terkumpul ke Server</span>
                        ) : sess ? (
                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] font-bold text-slate-700">
                              <span>
                                {answeredQ} / {totalQ} Soal
                              </span>
                              <span>{pct}%</span>
                            </div>
                            <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-500 rounded-full transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isFinished ? (
                          <span className="text-xs text-slate-400">Selesai</span>
                        ) : sess ? (
                          <div>
                            <span className="font-mono font-extrabold text-sm text-slate-800">
                              {formatSec(sess.remaining_seconds)}
                            </span>
                            {Number(sess.extra_minutes) > 0 && (
                              <span className="ml-1.5 px-1.5 py-0.5 bg-amber-100 text-amber-800 text-[10px] font-extrabold rounded">
                                +{sess.extra_minutes}m
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">{activeExam?.duration_minutes}:00</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {!isFinished ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={updatingTimeId === stu.id}
                              onClick={() => handleAddTimeStudent(stu, 5)}
                              className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200 rounded-lg text-[11px] font-bold transition"
                              title="Tambah 5 Menit"
                            >
                              +5m
                            </button>
                            <button
                              type="button"
                              disabled={updatingTimeId === stu.id}
                              onClick={() => handleAddTimeStudent(stu, 10)}
                              className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200 rounded-lg text-[11px] font-bold transition"
                              title="Tambah 10 Menit"
                            >
                              +10m
                            </button>
                            {sess && (
                              <button
                                type="button"
                                onClick={() => handleResetStudentSession(stu)}
                                className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                title="Reset Sesi Auto-Save Siswa"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 font-semibold">Terkunci</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {targetStudents.length === 0 && (
                  <tr>
                    <td colSpan="6" className="text-center py-8 text-slate-400 text-sm">
                      Tidak ada siswa terdaftar di kelas <b>{activeExam?.target_class}</b>.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
