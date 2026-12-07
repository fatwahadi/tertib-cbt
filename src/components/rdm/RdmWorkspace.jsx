import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  BookOpen,
  School,
  ClipboardCheck,
  Award,
  Sparkles,
  Download,
  Upload,
  Printer,
  RefreshCw,
  Plus,
  Save,
  CheckCircle2,
  UserCheck,
  Layers,
  Lock,
  Unlock,
  Trophy,
  Table2,
  Trash2,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  RDM_THEME,
  hitungNilaiDanCapaian,
  cariNilaiCbtSiswa,
  exportRowsToExcel,
  parseExcelFile,
} from './rdmHelpers';

const P5RA_PREDIKAT = ['BB', 'MB', 'BSH', 'SB'];

function generateMapelCode(namaMapel = '', existingCodes = new Set()) {
  const clean = String(namaMapel || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return 'MPL';

  const preset = {
    MATEMATIKA: 'MTK',
    'ILMU PENGETAHUAN ALAM': 'IPA',
    'ILMU PENGETAHUAN SOSIAL': 'IPS',
    'BAHASA INDONESIA': 'BIN',
    'BAHASA INGGRIS': 'BIG',
    'BAHASA ARAB': 'BAR',
    'AL QURAN HADIS': 'QUR',
    'AL QUR AN HADIS': 'QUR',
    'QUR AN HADIS': 'QUR',
    FIKIH: 'FIQ',
    FIQH: 'FIQ',
    'SEJARAH KEBUDAYAAN ISLAM': 'SKI',
    'AKIDAH AKHLAK': 'AAK',
    'AQIDAH AKHLAK': 'AAK',
    PKN: 'PKN',
    PPKN: 'PKN',
    PJOK: 'PJOK',
    PENJAS: 'PJOK',
    INFORMATIKA: 'INF',
    PRAKARYA: 'PRK',
    'SENI BUDAYA': 'SBD',
  };

  let baseCode = preset[clean];
  if (!baseCode) {
    const words = clean.split(' ').filter(Boolean);
    if (words.length >= 2) {
      baseCode = words.map((w) => w[0]).join('').slice(0, 4);
    } else {
      baseCode = clean.slice(0, 4);
    }
  }

  if (baseCode.length < 2) baseCode = `${baseCode}PL`;

  let candidate = baseCode;
  let counter = 2;
  while (existingCodes.has(candidate.toUpperCase())) {
    candidate = `${baseCode.slice(0, 3)}${counter}`;
    counter += 1;
  }

  return candidate;
}

function guessKelompokMapel(namaMapel = '') {
  const lower = String(namaMapel || '').toLowerCase();
  if (
    lower.includes('arab') ||
    lower.includes('quran') ||
    lower.includes('hadis') ||
    lower.includes('fikih') ||
    lower.includes('fiqh') ||
    lower.includes('akidah') ||
    lower.includes('aqidah') ||
    lower.includes('ski') ||
    lower.includes('tahfidz')
  ) {
    return 'PAI & Bahasa Arab';
  }
  if (lower.includes('daerah') || lower.includes('sunda') || lower.includes('jawa') || lower.includes('mulok')) {
    return 'Muatan Lokal';
  }
  return 'Umum';
}

export default function RdmWorkspace({
  currentUser,
  users = [],
  exams = [],
  submissions = [],
  showToast,
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef(null);

  // Master & State RDM
  const [madrasah, setMadrasah] = useState({
    id: null,
    nsm: '121232040001',
    npsn: '',
    nama_madrasah: 'MTs Subanul Yaum',
    jenjang: 'MTs',
    alamat: '',
    kabupaten: '',
    provinsi: '',
    nama_kepsek: '',
    nip_kepsek: '',
  });
  const [tahunList, setTahunList] = useState([]);
  const [activeTaId, setActiveTaId] = useState('');
  const [rombels, setRombels] = useState([]);
  const [siswaProfils, setSiswaProfils] = useState([]);
  const [mapelList, setMapelList] = useState([]);
  const [guruMapels, setGuruMapels] = useState([]);
  const [tpList, setTpList] = useState([]);
  const [nilaiTpMap, setNilaiTpMap] = useState({});
  const [nilaiAkhirMap, setNilaiAkhirMap] = useState({});
  const [walikelasMap, setWalikelasMap] = useState({});
  const [ekskulList, setEkskulList] = useState([]);
  const [prestasiList, setPrestasiList] = useState([]);
  const [projekList, setProjekList] = useState([]);
  const [nilaiP5raMap, setNilaiP5raMap] = useState({});

  // Penentuan peran & tab aktif
  const isAdmin = currentUser?.role === 'admin';
  const isKepsek = currentUser?.role === 'kepsek';
  const isStudent = currentUser?.role === 'siswa';

  const waliRombelSaya = useMemo(
    () => rombels.find((r) => String(r.wali_kelas_id) === String(currentUser?.id)),
    [rombels, currentUser]
  );
  const isWaliKelas = Boolean(waliRombelSaya) || isAdmin;

  const availableTabs = useMemo(() => {
    if (isStudent) return [{ id: 'rapor_siswa', label: 'Rapor Saya', icon: Award }];
    const tabs = [];
    if (isAdmin) tabs.push({ id: 'admin', label: 'Data & Pengaturan', icon: School });
    if (currentUser?.role === 'guru' || isAdmin) {
      tabs.push({ id: 'guru', label: 'Input Nilai Mapel', icon: BookOpen });
    }
    if (isWaliKelas) {
      tabs.push({ id: 'walikelas', label: 'Wali Kelas & Cetak Rapor', icon: ClipboardCheck });
      tabs.push({ id: 'p5ra', label: 'Projek P5RA', icon: Sparkles });
    }
    if (isKepsek || isAdmin) {
      tabs.push({ id: 'kepsek', label: 'Monitoring & Validasi', icon: Award });
    }
    return tabs.length > 0 ? tabs : [{ id: 'guru', label: 'Input Nilai Mapel', icon: BookOpen }];
  }, [isAdmin, isKepsek, isStudent, isWaliKelas, currentUser]);

  const [activeTab, setActiveTab] = useState('');
  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === activeTab)) {
      setActiveTab(availableTabs[0].id);
    }
  }, [availableTabs, activeTab]);

  // Form state Admin
  const [newTa, setNewTa] = useState({
    tahun: '2026/2027',
    semester: 'Ganjil',
    tempat_rapor: 'Bandung',
    tanggal_rapor: new Date().toISOString().slice(0, 10),
    is_active: true,
  });
  const [newRombel, setNewRombel] = useState({ tingkat: '7', nama_rombel: '', wali_kelas_id: '' });
  const [newMapel, setNewMapel] = useState({
    kode_mapel: '',
    nama_mapel: '',
    kelompok: 'Umum',
    kkm_standar: 75,
    urutan_rapor: 1,
  });
  const [newPlotting, setNewPlotting] = useState({
    guru_id: '',
    mapel_id: '',
    rombel_ids: [],
    bobot_sumatif_materi: 60,
    bobot_sas: 40,
  });

  // State Guru Mapel
  const myGuruMapels = useMemo(() => {
    if (isAdmin) return guruMapels;
    return guruMapels.filter((gm) => String(gm.guru_id) === String(currentUser?.id));
  }, [guruMapels, isAdmin, currentUser]);

  const [selectedGmId, setSelectedGmId] = useState('');
  useEffect(() => {
    if (myGuruMapels.length > 0 && !myGuruMapels.some((g) => g.id === selectedGmId)) {
      setSelectedGmId(myGuruMapels[0].id);
    }
  }, [myGuruMapels, selectedGmId]);

  const activeGm = useMemo(
    () => myGuruMapels.find((g) => g.id === selectedGmId) || null,
    [myGuruMapels, selectedGmId]
  );

  const isLocked = Boolean(activeGm?.is_locked);
  const [newTp, setNewTp] = useState({ kode_tp: '', deskripsi_tp: '' });

  // State Wali Kelas & Cetak Rapor
  const [selectedWaliRombelId, setSelectedWaliRombelId] = useState('');
  useEffect(() => {
    if (waliRombelSaya?.id) {
      setSelectedWaliRombelId(waliRombelSaya.id);
    } else if (rombels.length > 0 && !selectedWaliRombelId) {
      setSelectedWaliRombelId(rombels[0].id);
    }
  }, [waliRombelSaya, rombels, selectedWaliRombelId]);

  const [selectedPrintStudentId, setSelectedPrintStudentId] = useState('');
  const [showLeger, setShowLeger] = useState(true);
  const [newEkskul, setNewEkskul] = useState({
    student_id: '',
    nama_ekskul: 'Pramuka',
    predikat: 'Sangat Baik',
    keterangan: 'Aktif mengikuti kegiatan kepramukaan.',
  });
  const [newPrestasi, setNewPrestasi] = useState({
    student_id: '',
    jenis_prestasi: 'Akademik',
    keterangan: '',
  });

  // State P5RA
  const [newProjek, setNewProjek] = useState({
    rombel_id: '',
    tema: 'Kearifan Lokal',
    judul_projek: 'Budaya Santun & Literasi Madrasah',
    deskripsi_projek: '',
  });
  const [selectedProjekId, setSelectedProjekId] = useState('');

  const loadRdmData = useCallback(async (preferredTaId = null) => {
    setLoading(true);
    try {
      const [
        madRes,
        taRes,
        romRes,
        sisRes,
        mapRes,
        gmRes,
        tpRes,
        ntpRes,
        naRes,
        wkRes,
        eksRes,
        prsRes,
        prjRes,
        np5Res,
      ] = await Promise.all([
        supabase.from('rdm_madrasah').select('*').limit(1).maybeSingle(),
        supabase.from('rdm_tahun_ajaran').select('*').order('created_at', { ascending: false }),
        supabase.from('rdm_rombel').select('*').order('nama_rombel', { ascending: true }),
        supabase.from('rdm_siswa_profil').select('*'),
        supabase.from('rdm_mapel').select('*').order('urutan_rapor', { ascending: true }),
        supabase.from('rdm_guru_mapel').select('*'),
        supabase.from('rdm_tujuan_pembelajaran').select('*').order('urutan', { ascending: true }),
        supabase.from('rdm_nilai_tp').select('*'),
        supabase.from('rdm_nilai_akhir').select('*'),
        supabase.from('rdm_walikelas').select('*'),
        supabase.from('rdm_ekskul').select('*'),
        supabase.from('rdm_prestasi').select('*'),
        supabase.from('rdm_projek_p5ra').select('*'),
        supabase.from('rdm_nilai_p5ra').select('*'),
      ]);

      if (madRes.data) setMadrasah((prev) => ({ ...prev, ...madRes.data }));
      const tas = taRes.data || [];
      setTahunList(tas);

      if (preferredTaId) {
        setActiveTaId(preferredTaId);
      } else {
        const aktif = tas.find((t) => t.is_active) || tas[0];
        if (aktif) {
          setActiveTaId((prev) => (prev && tas.some((t) => String(t.id) === String(prev)) ? prev : aktif.id));
        } else {
          setActiveTaId('');
        }
      }

      setRombels(romRes.data || []);
      setSiswaProfils(sisRes.data || []);
      setMapelList(mapRes.data || []);
      setGuruMapels(gmRes.data || []);
      setTpList(tpRes.data || []);

      const nextNtp = {};
      (ntpRes.data || []).forEach((row) => {
        nextNtp[`${row.tp_id}_${row.student_id}`] = row.nilai;
      });
      setNilaiTpMap(nextNtp);

      const nextNa = {};
      (naRes.data || []).forEach((row) => {
        nextNa[`${row.guru_mapel_id}_${row.student_id}`] = row;
      });
      setNilaiAkhirMap(nextNa);

      const nextWk = {};
      (wkRes.data || []).forEach((row) => {
        nextWk[row.student_id] = row;
      });
      setWalikelasMap(nextWk);

      setEkskulList(eksRes.data || []);
      setPrestasiList(prsRes.data || []);

      const prjs = prjRes.data || [];
      setProjekList(prjs);
      if (prjs.length > 0 && !selectedProjekId) setSelectedProjekId(prjs[0].id);

      const nextNp5 = {};
      (np5Res.data || []).forEach((row) => {
        nextNp5[`${row.projek_id}_${row.student_id}`] = row;
      });
      setNilaiP5raMap(nextNp5);
    } catch (err) {
      console.error('Error loadRdmData:', err);
      showToast?.('Gagal memuat data RDM.', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedProjekId, showToast]);

  useEffect(() => {
    loadRdmData();
  }, [loadRdmData]);

  // Gabungkan data siswa dari `users` + profil RDM (`rdm_siswa_profil`)
  const enrichedStudents = useMemo(() => {
    const profilByUser = new Map(siswaProfils.map((p) => [String(p.user_id), p]));
    const rombelById = new Map(rombels.map((r) => [String(r.id), r]));

    return users
      .filter((u) => u.role === 'siswa')
      .map((u) => {
        const prof = profilByUser.get(String(u.id)) || {};
        const rom = prof.rombel_id ? rombelById.get(String(prof.rombel_id)) : null;
        return {
          ...u,
          profil_id: prof.id || null,
          rombel_id: prof.rombel_id || '',
          rombel_nama: rom?.nama_rombel || u.class_name || '',
          nis: prof.nis || u.exam_number || '',
          nisn: prof.nisn || '',
          jk: prof.jk || 'L',
        };
      })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [users, siswaProfils, rombels]);

  const teacherUsers = useMemo(
    () => users.filter((u) => ['guru', 'admin', 'kepsek'].includes(u.role)),
    [users]
  );

  // Tarik otomatis akun siswa dari `users` ke `rdm_siswa_profil`
  const handleSyncStudentsFromUsers = async () => {
    setSaving(true);
    try {
      const studentUsers = users.filter((u) => u.role === 'siswa');
      const existingIds = new Set(siswaProfils.map((p) => String(p.user_id)));
      const rombelByName = new Map(
        rombels.map((r) => [String(r.nama_rombel || '').trim().toUpperCase(), r.id])
      );

      const toInsert = studentUsers
        .filter((u) => !existingIds.has(String(u.id)))
        .map((u) => ({
          user_id: u.id,
          rombel_id: rombelByName.get(String(u.class_name || '').trim().toUpperCase()) || null,
          nis: u.exam_number || '',
          nisn: '',
          jk: 'L',
        }));

      if (toInsert.length > 0) {
        const { error } = await supabase.from('rdm_siswa_profil').insert(toInsert);
        if (error) throw error;
      }

      await loadRdmData(activeTaId || null);
      showToast?.(
        toInsert.length > 0
          ? `Berhasil menarik ${toInsert.length} siswa baru dari data pengguna.`
          : 'Data siswa RDM sudah tersinkron dengan tabel users.'
      );
    } catch (err) {
      console.error(err);
      showToast?.('Gagal sinkronisasi data siswa.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Simpan Profil Madrasah
  const handleSaveMadrasah = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        nsm: String(madrasah.nsm || '').trim(),
        npsn: String(madrasah.npsn || '').trim() || null,
        nama_madrasah: String(madrasah.nama_madrasah || '').trim(),
        jenjang: madrasah.jenjang || 'MTs',
        alamat: madrasah.alamat || null,
        kabupaten: madrasah.kabupaten || null,
        provinsi: madrasah.provinsi || null,
        nama_kepsek: String(madrasah.nama_kepsek || '').trim() || null,
        nip_kepsek: String(madrasah.nip_kepsek || '').trim() || null,
      };

      const query = madrasah.id
        ? supabase.from('rdm_madrasah').update(payload).eq('id', madrasah.id).select().maybeSingle()
        : supabase.from('rdm_madrasah').insert(payload).select().maybeSingle();

      const { data, error } = await query;
      if (error) throw error;

      if (data) {
        setMadrasah((prev) => ({ ...prev, ...data }));
      }
      await loadRdmData(activeTaId || null);
      showToast?.('Profil madrasah berhasil disimpan.');
    } catch (err) {
      console.error('Error save madrasah:', err);
      const detail =
        err?.message || err?.details || 'Periksa struktur kolom tabel rdm_madrasah di Supabase.';
      showToast?.(`Gagal menyimpan profil: ${detail}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Tambah / Aktifkan / Hapus Tahun Ajaran & Titimangsa Rapor
  const handleAddTahunAjaran = async (e) => {
    e.preventDefault();
    if (!newTa.tahun.trim()) return;
    setSaving(true);
    try {
      if (newTa.is_active && tahunList.length > 0) {
        const oldIds = tahunList.map((t) => t.id).filter(Boolean);
        if (oldIds.length > 0) {
          await supabase.from('rdm_tahun_ajaran').update({ is_active: false }).in('id', oldIds);
        }
      }

      const payload = {
        tahun: String(newTa.tahun || '').trim(),
        semester: newTa.semester || 'Ganjil',
        tempat_rapor: String(newTa.tempat_rapor || '').trim() || null,
        tanggal_rapor: newTa.tanggal_rapor || null,
        is_active: Boolean(newTa.is_active),
      };

      const { data, error } = await supabase
        .from('rdm_tahun_ajaran')
        .insert(payload)
        .select()
        .single();
      if (error) throw error;

      const nextId = data?.id || null;
      if (nextId) setActiveTaId(nextId);
      await loadRdmData(nextId);
      showToast?.('Tahun pelajaran & titimangsa rapor berhasil disimpan.');
    } catch (err) {
      console.error('Error add tahun ajaran:', err);
      showToast?.(`Gagal menyimpan tahun pelajaran: ${err?.message || ''}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSetActiveTahunAjaran = async (taId) => {
    if (!taId) return;
    setSaving(true);
    try {
      const allIds = tahunList.map((t) => t.id).filter(Boolean);
      if (allIds.length > 0) {
        await supabase.from('rdm_tahun_ajaran').update({ is_active: false }).in('id', allIds);
      }
      const { error } = await supabase
        .from('rdm_tahun_ajaran')
        .update({ is_active: true })
        .eq('id', taId);
      if (error) throw error;

      setActiveTaId(taId);
      await loadRdmData(taId);
      showToast?.('Tahun pelajaran aktif diperbarui.');
    } catch (err) {
      showToast?.(`Gagal mengaktifkan tahun pelajaran: ${err?.message || ''}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTahunAjaran = async (taId) => {
    if (!taId) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('rdm_tahun_ajaran').delete().eq('id', taId);
      if (error) throw error;
      const nextTa = String(activeTaId) === String(taId) ? null : activeTaId;
      await loadRdmData(nextTa);
      showToast?.('Tahun pelajaran dihapus.');
    } catch (err) {
      showToast?.(`Gagal menghapus tahun pelajaran: ${err?.message || ''}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Tambah Rombel
  const handleAddRombel = async (e) => {
    e.preventDefault();
    if (!newRombel.nama_rombel.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('rdm_rombel').insert({
        tahun_ajaran_id: activeTaId || null,
        tingkat: newRombel.tingkat,
        nama_rombel: newRombel.nama_rombel.trim(),
        wali_kelas_id: newRombel.wali_kelas_id || null,
      });
      if (error) throw error;
      setNewRombel({ tingkat: '7', nama_rombel: '', wali_kelas_id: '' });
      await loadRdmData(activeTaId || null);
      showToast?.('Rombongan belajar berhasil ditambahkan.');
    } catch (err) {
      showToast?.('Gagal menambah rombel.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Update NIS, NISN, atau Rombel siswa
  const handleUpdateSiswaProfil = async (student, field, value) => {
    try {
      const existing = siswaProfils.find((p) => String(p.user_id) === String(student.id));
      if (existing) {
        const { error } = await supabase
          .from('rdm_siswa_profil')
          .update({ [field]: value || null, updated_at: new Date().toISOString() })
          .eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('rdm_siswa_profil').insert({
          user_id: student.id,
          rombel_id: field === 'rombel_id' ? value || null : null,
          nis: field === 'nis' ? value : student.exam_number || '',
          nisn: field === 'nisn' ? value : '',
        });
        if (error) throw error;
      }
      await loadRdmData(activeTaId || null);
    } catch (err) {
      showToast?.('Gagal memperbarui data siswa.', 'error');
    }
  };

  // Master Mapel: Generate Kode Otomatis + Tarik dari Data Mapel Ujian
  const handleNamaMapelChange = (val) => {
    const existingCodes = new Set(mapelList.map((m) => String(m.kode_mapel || '').toUpperCase()));
    const autoCode = val.trim() ? generateMapelCode(val, existingCodes) : '';
    const autoKelompok = val.trim() ? guessKelompokMapel(val) : newMapel.kelompok;

    setNewMapel((prev) => ({
      ...prev,
      nama_mapel: val,
      kode_mapel: autoCode,
      kelompok: autoKelompok,
    }));
  };

  const handleAddMapel = async (e) => {
    e.preventDefault();
    if (!newMapel.nama_mapel.trim()) return;
    setSaving(true);
    try {
      const existingCodes = new Set(mapelList.map((m) => String(m.kode_mapel || '').toUpperCase()));
      const finalCode =
        String(newMapel.kode_mapel || '').trim().toUpperCase() ||
        generateMapelCode(newMapel.nama_mapel, existingCodes);

      const { error } = await supabase.from('rdm_mapel').insert({
        kode_mapel: finalCode,
        nama_mapel: newMapel.nama_mapel.trim(),
        kelompok: newMapel.kelompok,
        kkm_standar: Number(newMapel.kkm_standar) || 75,
        urutan_rapor: Number(newMapel.urutan_rapor) || mapelList.length + 1,
      });
      if (error) throw error;

      setNewMapel({
        kode_mapel: '',
        nama_mapel: '',
        kelompok: 'Umum',
        kkm_standar: 75,
        urutan_rapor: mapelList.length + 2,
      });
      await loadRdmData(activeTaId || null);
      showToast?.(`Mata pelajaran (${finalCode}) ditambahkan.`);
    } catch (err) {
      showToast?.(`Gagal menambah mapel: ${err?.message || ''}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePullMapelFromExams = async () => {
    const uniqueSubjects = Array.from(
      new Set(
        (exams || [])
          .map((ex) => String(ex?.subject || '').trim())
          .filter(Boolean)
      )
    );

    if (uniqueSubjects.length === 0) {
      showToast?.('Belum ada data mapel pada daftar ujian CBT.', 'error');
      return;
    }

    const existingNames = new Set(
      mapelList.map((m) => String(m.nama_mapel || '').trim().toLowerCase())
    );
    const existingCodes = new Set(
      mapelList.map((m) => String(m.kode_mapel || '').trim().toUpperCase())
    );

    const toInsert = [];
    let nextOrder = mapelList.length + 1;

    uniqueSubjects.forEach((subj) => {
      if (existingNames.has(subj.toLowerCase())) return;
      const code = generateMapelCode(subj, existingCodes);
      existingCodes.add(code.toUpperCase());
      existingNames.add(subj.toLowerCase());

      toInsert.push({
        kode_mapel: code,
        nama_mapel: subj,
        kelompok: guessKelompokMapel(subj),
        kkm_standar: 75,
        urutan_rapor: nextOrder++,
      });
    });

    if (toInsert.length === 0) {
      showToast?.('Semua mapel dari data ujian sudah ada di Master Mata Pelajaran.');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.from('rdm_mapel').insert(toInsert);
      if (error) throw error;
      await loadRdmData(activeTaId || null);
      showToast?.(`Berhasil menarik ${toInsert.length} mapel baru dari data ujian dengan kode otomatis.`);
    } catch (err) {
      console.error(err);
      showToast?.(`Gagal menarik mapel ujian: ${err?.message || ''}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Plotting Guru (Multi-Select Rombel)
  const handleTogglePlottingRombel = (rombelId) => {
    setNewPlotting((prev) => {
      const exists = prev.rombel_ids.some((id) => String(id) === String(rombelId));
      return {
        ...prev,
        rombel_ids: exists
          ? prev.rombel_ids.filter((id) => String(id) !== String(rombelId))
          : [...prev.rombel_ids, rombelId],
      };
    });
  };

  const handleSelectAllPlottingRombel = () => {
    setNewPlotting((prev) => {
      const allSelected = rombels.length > 0 && prev.rombel_ids.length === rombels.length;
      return {
        ...prev,
        rombel_ids: allSelected ? [] : rombels.map((r) => r.id),
      };
    });
  };

  const handleAddPlotting = async (e) => {
    e.preventDefault();
    if (
      !newPlotting.guru_id ||
      !newPlotting.mapel_id ||
      !Array.isArray(newPlotting.rombel_ids) ||
      newPlotting.rombel_ids.length === 0
    ) {
      showToast?.('Pilih guru, mata pelajaran, dan minimal satu rombel.', 'error');
      return;
    }
    setSaving(true);
    try {
      const rowsToUpsert = newPlotting.rombel_ids.map((rombelId) => ({
        tahun_ajaran_id: activeTaId || null,
        guru_id: newPlotting.guru_id,
        mapel_id: newPlotting.mapel_id,
        rombel_id: rombelId,
        bobot_sumatif_materi: Number(newPlotting.bobot_sumatif_materi) || 60,
        bobot_sas: Number(newPlotting.bobot_sas) || 40,
      }));

      const { error } = await supabase
        .from('rdm_guru_mapel')
        .upsert(rowsToUpsert, { onConflict: 'tahun_ajaran_id,mapel_id,rombel_id' });
      if (error) throw error;

      setNewPlotting((prev) => ({ ...prev, rombel_ids: [] }));
      await loadRdmData(activeTaId || null);
      showToast?.(`Plotting mengajar tersimpan untuk ${rowsToUpsert.length} rombel.`);
    } catch (err) {
      console.error(err);
      showToast?.('Gagal menyimpan plotting mengajar.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // --- GURU MAPEL: TP, Nilai TP, SAS, Kunci Nilai, Tarik CBT dari Mapel Ujian, Import/Export Excel ---
  const activeMapelObj = useMemo(
    () => mapelList.find((m) => m.id === activeGm?.mapel_id) || null,
    [mapelList, activeGm]
  );
  const activeRombelObj = useMemo(
    () => rombels.find((r) => r.id === activeGm?.rombel_id) || null,
    [rombels, activeGm]
  );

  const gmStudents = useMemo(() => {
    if (!activeGm) return [];
    const targetRomName = String(activeRombelObj?.nama_rombel || '').trim().toUpperCase();
    return enrichedStudents.filter(
      (s) =>
        String(s.rombel_id) === String(activeGm.rombel_id) ||
        (!s.rombel_id && targetRomName && String(s.rombel_nama).trim().toUpperCase() === targetRomName)
    );
  }, [enrichedStudents, activeGm, activeRombelObj]);

  const gmTps = useMemo(
    () => tpList.filter((tp) => String(tp.guru_mapel_id) === String(activeGm?.id)),
    [tpList, activeGm]
  );

  const handleToggleLockGm = async () => {
    if (!activeGm) return;
    setSaving(true);
    try {
      const nextLock = !Boolean(activeGm.is_locked);
      const { error } = await supabase
        .from('rdm_guru_mapel')
        .update({ is_locked: nextLock })
        .eq('id', activeGm.id);
      if (error) throw error;
      await loadRdmData(activeTaId || null);
      showToast?.(nextLock ? 'Nilai mata pelajaran dikunci.' : 'Kunci nilai dibuka.');
    } catch (err) {
      showToast?.('Gagal mengubah status kunci nilai.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTp = async (e) => {
    e.preventDefault();
    if (!activeGm?.id || !newTp.deskripsi_tp.trim() || isLocked) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('rdm_tujuan_pembelajaran').insert({
        guru_mapel_id: activeGm.id,
        kode_tp: newTp.kode_tp.trim() || `TP.${gmTps.length + 1}`,
        deskripsi_tp: newTp.deskripsi_tp.trim(),
        urutan: gmTps.length + 1,
      });
      if (error) throw error;
      setNewTp({ kode_tp: '', deskripsi_tp: '' });
      await loadRdmData(activeTaId || null);
      showToast?.('Tujuan Pembelajaran (TP) ditambahkan.');
    } catch (err) {
      showToast?.('Gagal menambah TP.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleChangeTpScore = (tpId, studentId, rawVal) => {
    if (isLocked) return;
    const val = rawVal === '' ? '' : Math.max(0, Math.min(100, Number(rawVal)));
    setNilaiTpMap((prev) => ({ ...prev, [`${tpId}_${studentId}`]: val }));
  };

  const handleChangeSasScore = (studentId, rawVal) => {
    if (isLocked) return;
    const val = rawVal === '' ? '' : Math.max(0, Math.min(100, Number(rawVal)));
    const key = `${activeGm?.id}_${studentId}`;
    setNilaiAkhirMap((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || {}),
        guru_mapel_id: activeGm?.id,
        student_id: studentId,
        nilai_sas: val,
        sumber_sas: 'manual',
      },
    }));
  };

  // Import Excel (.xlsx / .csv) untuk nilai TP & SAS
  const handleImportExcelFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeGm) return;
    if (isLocked) {
      showToast?.('Nilai sudah dikunci. Buka kunci terlebih dahulu untuk import Excel.', 'error');
      return;
    }

    try {
      const rows = await parseExcelFile(file);
      if (!Array.isArray(rows) || rows.length === 0) {
        showToast?.('File Excel kosong atau tidak terbaca.', 'error');
        return;
      }

      let matchedCount = 0;
      const nextNtp = { ...nilaiTpMap };
      const nextNa = { ...nilaiAkhirMap };

      rows.forEach((row) => {
        const rowNisn = String(row.NISN ?? row.nisn ?? '').trim();
        const rowNis = String(row.NIS ?? row.nis ?? '').trim();
        const rowNama = String(row['Nama Siswa'] ?? row.Nama ?? row.nama ?? '')
          .trim()
          .toLowerCase();

        const student = gmStudents.find(
          (s) =>
            (rowNisn && String(s.nisn || '').trim() === rowNisn) ||
            (rowNis && String(s.nis || '').trim() === rowNis) ||
            (rowNama && String(s.name || '').trim().toLowerCase() === rowNama)
        );
        if (!student) return;

        matchedCount += 1;

        gmTps.forEach((tp) => {
          const rawTp = row[tp.kode_tp] ?? row[tp.kode_tp?.toLowerCase()];
          if (rawTp !== '' && rawTp !== undefined && !Number.isNaN(Number(rawTp))) {
            nextNtp[`${tp.id}_${student.id}`] = Math.max(0, Math.min(100, Number(rawTp)));
          }
        });

        const rawSas = row['Nilai SAS'] ?? row.SAS ?? row.sas;
        if (rawSas !== '' && rawSas !== undefined && !Number.isNaN(Number(rawSas))) {
          const key = `${activeGm.id}_${student.id}`;
          nextNa[key] = {
            ...(nextNa[key] || {}),
            guru_mapel_id: activeGm.id,
            student_id: student.id,
            nilai_sas: Math.max(0, Math.min(100, Number(rawSas))),
            sumber_sas: 'manual',
          };
        }
      });

      setNilaiTpMap(nextNtp);
      setNilaiAkhirMap(nextNa);
      showToast?.(
        matchedCount > 0
          ? `Berhasil memuat nilai ${matchedCount} siswa dari Excel. Klik "Simpan Nilai & Capaian".`
          : 'Tidak ada baris Excel yang cocok dengan siswa pada kelas ini.'
      );
    } catch (err) {
      console.error(err);
      showToast?.('Gagal membaca file Excel.', 'error');
    }
  };

  // Tarik nilai ujian CBT langsung berdasarkan mapel ujian (`exam.subject`)
  const handlePullCbtScores = () => {
    if (!activeGm || gmStudents.length === 0) return;
    if (isLocked) {
      showToast?.('Nilai sudah dikunci.', 'error');
      return;
    }

    let pulledCount = 0;
    setNilaiAkhirMap((prev) => {
      const next = { ...prev };
      gmStudents.forEach((stu) => {
        const res = cariNilaiCbtSiswa({
          student: stu,
          mapelNama: activeMapelObj?.nama_mapel,
          rombelNama: activeRombelObj?.nama_rombel,
          exams,
          submissions,
        });
        if (res) {
          pulledCount += 1;
          const key = `${activeGm.id}_${stu.id}`;
          next[key] = {
            ...(next[key] || {}),
            guru_mapel_id: activeGm.id,
            student_id: stu.id,
            nilai_sas: res.nilai,
            sumber_sas: 'cbt_submission',
            source_exam_id: res.examId,
          };
        }
      });
      return next;
    });

    showToast?.(
      pulledCount > 0
        ? `Berhasil menarik nilai CBT mapel "${activeMapelObj?.nama_mapel}" untuk ${pulledCount} siswa. Klik "Simpan Nilai & Capaian".`
        : `Tidak ditemukan nilai ujian CBT untuk mapel "${activeMapelObj?.nama_mapel || ''}".`
    );
  };

  // Simpan semua nilai TP & hitung ulang nilai akhir + deskripsi capaian otomatis
  const handleSaveAllMapelScores = async () => {
    if (!activeGm) return;
    setSaving(true);
    try {
      const tpRowsToUpsert = [];
      gmTps.forEach((tp) => {
        gmStudents.forEach((stu) => {
          const val = nilaiTpMap[`${tp.id}_${stu.id}`];
          if (val !== '' && val !== undefined && Number.isFinite(Number(val))) {
            tpRowsToUpsert.push({
              tp_id: tp.id,
              student_id: stu.id,
              nilai: Number(val),
              updated_at: new Date().toISOString(),
            });
          }
        });
      });

      if (tpRowsToUpsert.length > 0) {
        const { error: tpErr } = await supabase
          .from('rdm_nilai_tp')
          .upsert(tpRowsToUpsert, { onConflict: 'tp_id,student_id' });
        if (tpErr) throw tpErr;
      }

      const finalRowsToUpsert = gmStudents.map((stu) => {
        const existingNa = nilaiAkhirMap[`${activeGm.id}_${stu.id}`] || {};
        const tpScoresForStudent = gmTps.map((tp) => ({
          ...tp,
          nilai: nilaiTpMap[`${tp.id}_${stu.id}`],
        }));

        const calc = hitungNilaiDanCapaian({
          tpScores: tpScoresForStudent,
          nilaiSas: existingNa.nilai_sas ?? 0,
          bobotMateri: activeGm.bobot_sumatif_materi,
          bobotSas: activeGm.bobot_sas,
          namaSiswa: stu.name,
        });

        return {
          guru_mapel_id: activeGm.id,
          student_id: stu.id,
          rata_rata_tp: calc.rata_rata_tp,
          nilai_sas: calc.nilai_sas,
          sumber_sas: existingNa.sumber_sas || 'manual',
          source_exam_id: existingNa.source_exam_id || null,
          nilai_rapor: calc.nilai_rapor,
          deskripsi_capaian: calc.deskripsi_capaian,
          updated_at: new Date().toISOString(),
        };
      });

      if (finalRowsToUpsert.length > 0) {
        const { error: naErr } = await supabase
          .from('rdm_nilai_akhir')
          .upsert(finalRowsToUpsert, { onConflict: 'guru_mapel_id,student_id' });
        if (naErr) throw naErr;
      }

      await loadRdmData(activeTaId || null);
      showToast?.('Nilai TP, Nilai Rapor, dan Deskripsi Capaian berhasil disimpan!');
    } catch (err) {
      console.error(err);
      showToast?.('Gagal menyimpan nilai mata pelajaran.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportMapelExcel = () => {
    const rows = gmStudents.map((stu, idx) => {
      const na = nilaiAkhirMap[`${activeGm?.id}_${stu.id}`] || {};
      const tpScores = gmTps.map((tp) => ({
        ...tp,
        nilai: nilaiTpMap[`${tp.id}_${stu.id}`],
      }));
      const calc = hitungNilaiDanCapaian({
        tpScores,
        nilaiSas: na.nilai_sas ?? 0,
        bobotMateri: activeGm?.bobot_sumatif_materi,
        bobotSas: activeGm?.bobot_sas,
        namaSiswa: stu.name,
      });

      const base = {
        No: idx + 1,
        NISN: stu.nisn || '',
        NIS: stu.nis || '',
        'Nama Siswa': stu.name,
        Kelas: stu.rombel_nama || '',
      };
      gmTps.forEach((tp) => {
        base[tp.kode_tp] = nilaiTpMap[`${tp.id}_${stu.id}`] ?? '';
      });
      base['Rata-rata TP'] = calc.rata_rata_tp;
      base['Nilai SAS'] = calc.nilai_sas;
      base['Nilai Rapor'] = calc.nilai_rapor;
      base.Predikat = calc.predikat;
      base['Deskripsi Capaian Kompetensi'] = calc.deskripsi_capaian;
      return base;
    });

    exportRowsToExcel(
      rows,
      `RDM-${activeMapelObj?.nama_mapel || 'Mapel'}-${activeRombelObj?.nama_rombel || 'Kelas'}.xlsx`,
      'Nilai Mapel'
    );
  };

  // --- WALI KELAS: Absensi, Ekskul, Prestasi, Leger & Rapor ---
  const selectedWaliRombelObj = useMemo(
    () => rombels.find((r) => r.id === selectedWaliRombelId) || null,
    [rombels, selectedWaliRombelId]
  );

  const waliStudents = useMemo(() => {
    if (!selectedWaliRombelId) return enrichedStudents;
    const romName = String(selectedWaliRombelObj?.nama_rombel || '').trim().toUpperCase();
    return enrichedStudents.filter(
      (s) =>
        String(s.rombel_id) === String(selectedWaliRombelId) ||
        (!s.rombel_id && romName && String(s.rombel_nama).trim().toUpperCase() === romName)
    );
  }, [enrichedStudents, selectedWaliRombelId, selectedWaliRombelObj]);

  useEffect(() => {
    if (waliStudents.length > 0 && !waliStudents.some((s) => s.id === selectedPrintStudentId)) {
      setSelectedPrintStudentId(waliStudents[0].id);
    }
  }, [waliStudents, selectedPrintStudentId]);

  const handleWalikelasFieldChange = (studentId, field, value) => {
    setWalikelasMap((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {}),
        student_id: studentId,
        [field]: value,
      },
    }));
  };

  const handleSaveWalikelasBatch = async () => {
    setSaving(true);
    try {
      const rows = waliStudents.map((stu) => {
        const wk = walikelasMap[stu.id] || {};
        return {
          tahun_ajaran_id: activeTaId || null,
          student_id: stu.id,
          sakit: Number(wk.sakit) || 0,
          izin: Number(wk.izin) || 0,
          alpha: Number(wk.alpha) || 0,
          catatan_walikelas: wk.catatan_walikelas || '',
          keputusan_kenaikan: wk.keputusan_kenaikan || '',
          updated_at: new Date().toISOString(),
        };
      });

      const { error } = await supabase
        .from('rdm_walikelas')
        .upsert(rows, { onConflict: 'tahun_ajaran_id,student_id' });
      if (error) throw error;
      await loadRdmData(activeTaId || null);
      showToast?.('Data kehadiran, catatan wali kelas, dan keputusan tersimpan.');
    } catch (err) {
      showToast?.('Gagal menyimpan data wali kelas.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddEkskul = async (e) => {
    e.preventDefault();
    const targetStudentId = newEkskul.student_id || selectedPrintStudentId || waliStudents[0]?.id;
    if (!targetStudentId || !newEkskul.nama_ekskul.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('rdm_ekskul').insert({
        tahun_ajaran_id: activeTaId || null,
        student_id: targetStudentId,
        nama_ekskul: newEkskul.nama_ekskul.trim(),
        predikat: newEkskul.predikat,
        keterangan: newEkskul.keterangan.trim(),
      });
      if (error) throw error;
      await loadRdmData(activeTaId || null);
      showToast?.('Nilai ekstrakurikuler ditambahkan.');
    } catch (err) {
      showToast?.('Gagal menambah ekstrakurikuler.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddPrestasi = async (e) => {
    e.preventDefault();
    const targetStudentId = newPrestasi.student_id || selectedPrintStudentId || waliStudents[0]?.id;
    if (!targetStudentId || !newPrestasi.keterangan.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('rdm_prestasi').insert({
        tahun_ajaran_id: activeTaId || null,
        student_id: targetStudentId,
        jenis_prestasi: newPrestasi.jenis_prestasi,
        keterangan: newPrestasi.keterangan.trim(),
      });
      if (error) throw error;
      setNewPrestasi({ ...newPrestasi, keterangan: '' });
      await loadRdmData(activeTaId || null);
      showToast?.('Prestasi siswa ditambahkan.');
    } catch (err) {
      showToast?.('Gagal menambah prestasi siswa.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Leger Kelas (seluruh mapel pada rombel terpilih)
  const legerMapels = useMemo(() => {
    if (!selectedWaliRombelId) return [];
    const romName = String(selectedWaliRombelObj?.nama_rombel || '').trim().toUpperCase();
    const gms = guruMapels.filter((gm) => {
      const rom = rombels.find((r) => r.id === gm.rombel_id);
      return (
        String(gm.rombel_id) === String(selectedWaliRombelId) ||
        (romName && String(rom?.nama_rombel || '').trim().toUpperCase() === romName)
      );
    });
    const mapIds = [...new Set(gms.map((g) => g.mapel_id))];
    return mapIds
      .map((mid) => mapelList.find((m) => m.id === mid))
      .filter(Boolean)
      .sort((a, b) => (a.urutan_rapor ?? 99) - (b.urutan_rapor ?? 99));
  }, [selectedWaliRombelId, selectedWaliRombelObj, guruMapels, rombels, mapelList]);

  const handleExportLegerExcel = () => {
    const rows = waliStudents.map((stu, idx) => {
      const rowObj = {
        No: idx + 1,
        NISN: stu.nisn || '-',
        'Nama Siswa': stu.name,
      };
      let total = 0;
      legerMapels.forEach((mp) => {
        const gm = guruMapels.find(
          (g) => String(g.mapel_id) === String(mp.id) && String(g.rombel_id) === String(selectedWaliRombelId)
        );
        const val = gm ? nilaiAkhirMap[`${gm.id}_${stu.id}`]?.nilai_rapor ?? 0 : 0;
        rowObj[mp.kode_mapel || mp.nama_mapel] = val;
        total += Number(val) || 0;
      });
      rowObj.Jumlah = total;
      rowObj['Rata-rata'] =
        legerMapels.length > 0 ? Number((total / legerMapels.length).toFixed(2)) : 0;
      return rowObj;
    });

    exportRowsToExcel(
      rows,
      `Leger-RDM-${selectedWaliRombelObj?.nama_rombel || 'Kelas'}.xlsx`,
      'Leger Nilai'
    );
  };

  // --- P5RA ---
  const handleAddProjek = async (e) => {
    e.preventDefault();
    const targetRomId = newProjek.rombel_id || selectedWaliRombelId || rombels[0]?.id;
    if (!newProjek.judul_projek.trim()) return;
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('rdm_projek_p5ra')
        .insert({
          tahun_ajaran_id: activeTaId || null,
          rombel_id: targetRomId || null,
          tema: newProjek.tema,
          judul_projek: newProjek.judul_projek.trim(),
          deskripsi_projek: newProjek.deskripsi_projek.trim(),
        })
        .select()
        .single();
      if (error) throw error;
      setNewProjek({ ...newProjek, judul_projek: '', deskripsi_projek: '' });
      if (data?.id) setSelectedProjekId(data.id);
      await loadRdmData(activeTaId || null);
      showToast?.('Projek P5RA berhasil dibuat.');
    } catch (err) {
      showToast?.('Gagal membuat projek P5RA.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveP5raStudent = async (studentId, predikat, catatan) => {
    if (!selectedProjekId) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('rdm_nilai_p5ra').upsert(
        {
          projek_id: selectedProjekId,
          student_id: studentId,
          nilai_dimensi: [{ dimensi: 'Profil Pelajar Pancasila & Rahmatan lil Alamin', predikat }],
          catatan_proses: catatan || '',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'projek_id,student_id' }
      );
      if (error) throw error;
      await loadRdmData(activeTaId || null);
      showToast?.('Capaian P5RA siswa tersimpan.');
    } catch (err) {
      showToast?.('Gagal menyimpan capaian P5RA.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Validasi Kepala Madrasah
  const handleToggleValidasiKepsek = async (studentId, currentVal) => {
    try {
      const existing = walikelasMap[studentId] || {};
      const { error } = await supabase.from('rdm_walikelas').upsert(
        {
          tahun_ajaran_id: activeTaId || null,
          student_id: studentId,
          sakit: existing.sakit || 0,
          izin: existing.izin || 0,
          alpha: existing.alpha || 0,
          catatan_walikelas: existing.catatan_walikelas || '',
          keputusan_kenaikan: existing.keputusan_kenaikan || '',
          is_validated_kepsek: !currentVal,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tahun_ajaran_id,student_id' }
      );
      if (error) throw error;
      await loadRdmData(activeTaId || null);
      showToast?.(!currentVal ? 'Rapor siswa divalidasi.' : 'Validasi rapor dibatalkan.');
    } catch (err) {
      showToast?.('Gagal memperbarui validasi.', 'error');
    }
  };

  // Data Rapor Siswa yang sedang dipilih
  const studentForReport = useMemo(() => {
    if (isStudent) {
      return enrichedStudents.find((s) => String(s.id) === String(currentUser?.id)) || currentUser;
    }
    return waliStudents.find((s) => String(s.id) === String(selectedPrintStudentId)) || waliStudents[0] || null;
  }, [isStudent, enrichedStudents, currentUser, waliStudents, selectedPrintStudentId]);

  const reportRombelObj = useMemo(() => {
    if (!studentForReport) return null;
    if (studentForReport.rombel_id) {
      const byId = rombels.find((r) => String(r.id) === String(studentForReport.rombel_id));
      if (byId) return byId;
    }
    const rName = String(studentForReport.rombel_nama || studentForReport.class_name || '')
      .trim()
      .toUpperCase();
    return rombels.find((r) => String(r.nama_rombel || '').trim().toUpperCase() === rName) || null;
  }, [studentForReport, rombels]);

  const reportWaliKelasUser = useMemo(() => {
    if (!reportRombelObj?.wali_kelas_id) return null;
    return users.find((u) => String(u.id) === String(reportRombelObj.wali_kelas_id)) || null;
  }, [reportRombelObj, users]);

  const studentMapelReportRows = useMemo(() => {
    if (!studentForReport) return [];
    const stuRomName = String(studentForReport.rombel_nama || '').trim().toUpperCase();

    const relevantGms = guruMapels.filter((gm) => {
      const rom = rombels.find((r) => r.id === gm.rombel_id);
      return (
        String(gm.rombel_id) === String(studentForReport.rombel_id) ||
        (stuRomName && String(rom?.nama_rombel || '').trim().toUpperCase() === stuRomName)
      );
    });

    return relevantGms
      .map((gm) => {
        const mp = mapelList.find((m) => m.id === gm.mapel_id);
        const na = nilaiAkhirMap[`${gm.id}_${studentForReport.id}`];
        const nilaiAngka = na?.nilai_rapor ?? 0;
        let predikat = 'Perlu Bimbingan';
        if (nilaiAngka >= 90) predikat = 'Sangat Baik';
        else if (nilaiAngka >= 80) predikat = 'Baik';
        else if (nilaiAngka >= 75) predikat = 'Cukup';

        return {
          urutan: mp?.urutan_rapor ?? 99,
          kelompok: mp?.kelompok || 'Umum',
          kode_mapel: mp?.kode_mapel || '-',
          nama_mapel: mp?.nama_mapel || 'Mata Pelajaran',
          nilai_rapor: nilaiAngka,
          predikat,
          deskripsi_capaian:
            na?.deskripsi_capaian || 'Capaian kompetensi belum diinput oleh guru mata pelajaran.',
        };
      })
      .sort((a, b) => a.urutan - b.urutan || a.nama_mapel.localeCompare(b.nama_mapel));
  }, [studentForReport, guruMapels, rombels, mapelList, nilaiAkhirMap]);

  const activeTaObj = useMemo(
    () => tahunList.find((t) => String(t.id) === String(activeTaId)) || tahunList[0] || null,
    [tahunList, activeTaId]
  );

  return (
    <div
      className="rounded-3xl p-4 sm:p-6 border shadow-sm transition"
      style={{ backgroundColor: RDM_THEME.canvas, borderColor: RDM_THEME.border }}
    >
      {/* Header RDM Seragam dengan Web App Ujian */}
      <div
        className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b"
        style={{ borderColor: RDM_THEME.border }}
      >
        <div>
          <div
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold mb-2"
            style={{ backgroundColor: RDM_THEME.primarySoft, color: RDM_THEME.primary }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Rapor Digital Madrasah • Kurikulum Merdeka</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold" style={{ color: RDM_THEME.primaryDark }}>
            {madrasah.nama_madrasah || 'Rapor Digital Madrasah'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            NSM: <strong>{madrasah.nsm || '-'}</strong> • Tahun Pelajaran:{' '}
            <strong>{activeTaObj ? `${activeTaObj.tahun} (${activeTaObj.semester})` : 'Belum diatur'}</strong>
            {activeTaObj?.tempat_rapor || activeTaObj?.tanggal_rapor ? (
              <span className="text-slate-500">
                {' '}
                • Titimangsa: <strong>{activeTaObj.tempat_rapor || '-'}</strong>,{' '}
                <strong>{activeTaObj.tanggal_rapor || '-'}</strong>
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {tahunList.length > 0 && (
            <select
              value={activeTaId}
              onChange={(e) => setActiveTaId(e.target.value)}
              className="px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-white border text-slate-700 focus:outline-none"
              style={{ borderColor: RDM_THEME.primaryBorder }}
            >
              {tahunList.map((ta) => (
                <option key={ta.id} value={ta.id}>
                  {ta.tahun} - {ta.semester} {ta.is_active ? '(Aktif)' : ''}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => loadRdmData(activeTaId || null)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-white border text-slate-700 hover:bg-slate-50 transition"
            style={{ borderColor: RDM_THEME.border }}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {/* Navigasi Tab */}
      <div className="flex flex-wrap gap-2 my-5 print:hidden">
        {availableTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-semibold transition border"
              style={
                isActive
                  ? {
                      backgroundColor: RDM_THEME.primary,
                      color: '#FFFFFF',
                      borderColor: RDM_THEME.primary,
                    }
                  : {
                      backgroundColor: RDM_THEME.card,
                      color: '#334155',
                      borderColor: RDM_THEME.border,
                    }
              }
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: ADMIN / OPERATOR ================= */}
      {activeTab === 'admin' && isAdmin && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveMadrasah}
            className="bg-white rounded-2xl p-5 border space-y-4"
            style={{ borderColor: RDM_THEME.border }}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
                Identitas Madrasah & Kepala Madrasah
              </h3>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                style={{ backgroundColor: RDM_THEME.primary }}
              >
                <Save className="w-4 h-4" />
                <span>Simpan Profil</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nama Madrasah</label>
                <input
                  type="text"
                  value={madrasah.nama_madrasah}
                  onChange={(e) => setMadrasah({ ...madrasah, nama_madrasah: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">NSM</label>
                <input
                  type="text"
                  value={madrasah.nsm}
                  onChange={(e) => setMadrasah({ ...madrasah, nsm: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nama Kepala Madrasah</label>
                <input
                  type="text"
                  value={madrasah.nama_kepsek || ''}
                  onChange={(e) => setMadrasah({ ...madrasah, nama_kepsek: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">NIP / NUPTK Kepsek</label>
                <input
                  type="text"
                  value={madrasah.nip_kepsek || ''}
                  onChange={(e) => setMadrasah({ ...madrasah, nip_kepsek: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
              </div>
            </div>
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={handleAddTahunAjaran}
              className="bg-white rounded-2xl p-5 border space-y-3"
              style={{ borderColor: RDM_THEME.border }}
            >
              <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
                Tahun Pelajaran & Titimangsa Rapor
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="2026/2027"
                  value={newTa.tahun}
                  onChange={(e) => setNewTa({ ...newTa, tahun: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
                <select
                  value={newTa.semester}
                  onChange={(e) => setNewTa({ ...newTa, semester: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
                <input
                  type="text"
                  placeholder="Tempat Rapor (misal: Garut)"
                  value={newTa.tempat_rapor}
                  onChange={(e) => setNewTa({ ...newTa, tempat_rapor: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
                <input
                  type="date"
                  value={newTa.tanggal_rapor}
                  onChange={(e) => setNewTa({ ...newTa, tanggal_rapor: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                style={{ backgroundColor: RDM_THEME.primary }}
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Tahun Ajaran</span>
              </button>

              {tahunList.length > 0 && (
                <div className="pt-2 space-y-2">
                  <p className="text-xs font-semibold text-slate-600">
                    Daftar Tahun Pelajaran & Titimangsa Tersimpan ({tahunList.length}):
                  </p>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {tahunList.map((ta) => {
                      const isCurrent = String(ta.id) === String(activeTaId);
                      return (
                        <div
                          key={ta.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs"
                          style={{
                            borderColor: isCurrent ? RDM_THEME.primaryBorder : RDM_THEME.border,
                            backgroundColor: isCurrent ? RDM_THEME.primarySoft : RDM_THEME.canvas,
                          }}
                        >
                          <div>
                            <strong className="text-slate-800">
                              {ta.tahun} • {ta.semester}
                            </strong>
                            <span className="text-slate-600 block">
                              Titimangsa: {ta.tempat_rapor || '-'}, {ta.tanggal_rapor || '-'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {isCurrent ? (
                              <span
                                className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                                style={{ backgroundColor: RDM_THEME.primary, color: '#FFFFFF' }}
                              >
                                Aktif
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSetActiveTahunAjaran(ta.id)}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border text-slate-700 hover:bg-slate-50"
                                style={{ borderColor: RDM_THEME.border }}
                              >
                                Aktifkan
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteTahunAjaran(ta.id)}
                              title="Hapus tahun ajaran"
                              className="p-1.5 rounded-lg bg-white border text-rose-600 hover:bg-rose-50"
                              style={{ borderColor: RDM_THEME.border }}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </form>

            <form
              onSubmit={handleAddRombel}
              className="bg-white rounded-2xl p-5 border space-y-3"
              style={{ borderColor: RDM_THEME.border }}
            >
              <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
                Rombongan Belajar (Rombel) & Wali Kelas
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={newRombel.tingkat}
                  onChange={(e) => setNewRombel({ ...newRombel, tingkat: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  <option value="7">Kelas 7</option>
                  <option value="8">Kelas 8</option>
                  <option value="9">Kelas 9</option>
                </select>
                <input
                  type="text"
                  placeholder="Nama Rombel (VII-A)"
                  value={newRombel.nama_rombel}
                  onChange={(e) => setNewRombel({ ...newRombel, nama_rombel: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
                <select
                  value={newRombel.wali_kelas_id}
                  onChange={(e) => setNewRombel({ ...newRombel, wali_kelas_id: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  <option value="">-- Pilih Wali Kelas --</option>
                  {teacherUsers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                style={{ backgroundColor: RDM_THEME.primary }}
              >
                <Plus className="w-4 h-4" />
                <span>Simpan Rombel</span>
              </button>

              <div className="pt-2 flex flex-wrap gap-2">
                {rombels.map((r) => {
                  const wk = teacherUsers.find((t) => String(t.id) === String(r.wali_kelas_id));
                  return (
                    <span
                      key={r.id}
                      className="px-3 py-1 rounded-full text-xs font-medium border"
                      style={{ backgroundColor: RDM_THEME.surfaceSoft, borderColor: RDM_THEME.border }}
                    >
                      <strong>{r.nama_rombel}</strong> • WK: {wk?.name || '-'}
                    </span>
                  );
                })}
              </div>
            </form>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={handleAddMapel}
              className="bg-white rounded-2xl p-5 border space-y-3"
              style={{ borderColor: RDM_THEME.border }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
                  Master Mata Pelajaran
                </h3>
                <button
                  type="button"
                  onClick={handlePullMapelFromExams}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
                  style={{
                    backgroundColor: RDM_THEME.primarySoft,
                    color: RDM_THEME.primary,
                    borderColor: RDM_THEME.primaryBorder,
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Tarik dari Mapel Ujian</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Kode otomatis (bisa diedit)"
                  value={newMapel.kode_mapel}
                  onChange={(e) =>
                    setNewMapel({ ...newMapel, kode_mapel: e.target.value.toUpperCase() })
                  }
                  className="px-3 py-2 rounded-xl border text-sm font-semibold uppercase"
                  style={{ borderColor: RDM_THEME.border }}
                />
                <input
                  type="text"
                  placeholder="Nama Mata Pelajaran"
                  value={newMapel.nama_mapel}
                  onChange={(e) => handleNamaMapelChange(e.target.value)}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
                <select
                  value={newMapel.kelompok}
                  onChange={(e) => setNewMapel({ ...newMapel, kelompok: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  <option value="PAI & Bahasa Arab">PAI & Bahasa Arab</option>
                  <option value="Umum">Mata Pelajaran Umum</option>
                  <option value="Muatan Lokal">Muatan Lokal</option>
                </select>
                <input
                  type="number"
                  placeholder="Urutan Rapor"
                  value={newMapel.urutan_rapor}
                  onChange={(e) => setNewMapel({ ...newMapel, urutan_rapor: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                  style={{ backgroundColor: RDM_THEME.primary }}
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Mapel</span>
                </button>
                <span className="text-[11px] text-slate-500">
                  Kode mapel otomatis dibuat; tambah manual hanya jika ada nama yang perlu disesuaikan.
                </span>
              </div>

              {mapelList.length > 0 && (
                <div className="pt-2 flex flex-wrap gap-1.5">
                  {mapelList.map((mp) => (
                    <span
                      key={mp.id}
                      className="px-2.5 py-1 rounded-full text-xs font-medium border"
                      style={{ backgroundColor: RDM_THEME.surfaceSoft, borderColor: RDM_THEME.border }}
                    >
                      <strong>{mp.kode_mapel}</strong> • {mp.nama_mapel}
                    </span>
                  ))}
                </div>
              )}
            </form>

            <form
              onSubmit={handleAddPlotting}
              className="bg-white rounded-2xl p-5 border space-y-3"
              style={{ borderColor: RDM_THEME.border }}
            >
              <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
                Plotting Guru Mengajar & Bobot Nilai
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={newPlotting.guru_id}
                  onChange={(e) => setNewPlotting({ ...newPlotting, guru_id: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  <option value="">-- Guru Mapel --</option>
                  {teacherUsers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newPlotting.mapel_id}
                  onChange={(e) => setNewPlotting({ ...newPlotting, mapel_id: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  <option value="">-- Mata Pelajaran --</option>
                  {mapelList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nama_mapel}
                    </option>
                  ))}
                </select>
              </div>

              {/* Multi-Select Rombel */}
              <div
                className="rounded-xl p-3 border space-y-2"
                style={{ borderColor: RDM_THEME.border, backgroundColor: RDM_THEME.canvas }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">
                    Pilih Rombel ({newPlotting.rombel_ids.length} terpilih):
                  </span>
                  {rombels.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSelectAllPlottingRombel}
                      className="text-xs font-semibold underline"
                      style={{ color: RDM_THEME.primary }}
                    >
                      {newPlotting.rombel_ids.length === rombels.length
                        ? 'Bersihkan Pilihan'
                        : 'Pilih Semua Rombel'}
                    </button>
                  )}
                </div>

                {rombels.length === 0 ? (
                  <p className="text-xs text-slate-400">Belum ada rombel terdaftar.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {rombels.map((r) => {
                      const selected = newPlotting.rombel_ids.some(
                        (id) => String(id) === String(r.id)
                      );
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => handleTogglePlottingRombel(r.id)}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
                          style={
                            selected
                              ? {
                                  backgroundColor: RDM_THEME.primary,
                                  color: '#FFFFFF',
                                  borderColor: RDM_THEME.primary,
                                }
                              : {
                                  backgroundColor: '#FFFFFF',
                                  color: '#334155',
                                  borderColor: RDM_THEME.border,
                                }
                          }
                        >
                          {selected ? '✓ ' : ''}
                          {r.nama_rombel}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Bobot Sumatif Materi / TP (%)</label>
                  <input
                    type="number"
                    value={newPlotting.bobot_sumatif_materi}
                    onChange={(e) =>
                      setNewPlotting({ ...newPlotting, bobot_sumatif_materi: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{ borderColor: RDM_THEME.border }}
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Bobot SAS / Asesmen Akhir (%)</label>
                  <input
                    type="number"
                    value={newPlotting.bobot_sas}
                    onChange={(e) =>
                      setNewPlotting({ ...newPlotting, bobot_sas: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                    style={{ borderColor: RDM_THEME.border }}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                style={{ backgroundColor: RDM_THEME.primary }}
              >
                <Layers className="w-4 h-4" />
                <span>Simpan Plotting</span>
              </button>
            </form>
          </div>

          {/* Tarik & Lengkapi Data Siswa dari Tabel `users` */}
          <div
            className="bg-white rounded-2xl p-5 border space-y-4"
            style={{ borderColor: RDM_THEME.border }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
                  Sinkronisasi & Profil Rapor Siswa ({enrichedStudents.length} Siswa)
                </h3>
                <p className="text-xs text-slate-500">
                  Tarik otomatis akun siswa dari tabel <code>users</code> lalu lengkapi NISN & Rombel RDM.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSyncStudentsFromUsers}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                style={{ backgroundColor: RDM_THEME.primary }}
              >
                <UserCheck className="w-4 h-4" />
                <span>Tarik Data Siswa dari Users</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr style={{ backgroundColor: RDM_THEME.primarySoft, color: RDM_THEME.primaryDark }}>
                    <th className="p-2.5 rounded-tl-xl">Nama Siswa</th>
                    <th className="p-2.5">Kelas CBT</th>
                    <th className="p-2.5">NIS</th>
                    <th className="p-2.5">NISN</th>
                    <th className="p-2.5 rounded-tr-xl">Rombel RDM</th>
                  </tr>
                </thead>
                <tbody>
                  {enrichedStudents.map((stu) => (
                    <tr key={stu.id} className="border-b" style={{ borderColor: RDM_THEME.border }}>
                      <td className="p-2.5 font-medium">{stu.name}</td>
                      <td className="p-2.5 text-slate-500">{stu.class_name || '-'}</td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          defaultValue={stu.nis}
                          onBlur={(e) => handleUpdateSiswaProfil(stu, 'nis', e.target.value)}
                          className="w-28 px-2 py-1 rounded-lg border text-xs"
                          style={{ borderColor: RDM_THEME.border }}
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          defaultValue={stu.nisn}
                          placeholder="NISN"
                          onBlur={(e) => handleUpdateSiswaProfil(stu, 'nisn', e.target.value)}
                          className="w-32 px-2 py-1 rounded-lg border text-xs"
                          style={{ borderColor: RDM_THEME.border }}
                        />
                      </td>
                      <td className="p-2.5">
                        <select
                          value={stu.rombel_id || ''}
                          onChange={(e) => handleUpdateSiswaProfil(stu, 'rombel_id', e.target.value)}
                          className="px-2.5 py-1 rounded-lg border text-xs bg-white"
                          style={{ borderColor: RDM_THEME.border }}
                        >
                          <option value="">-- Pilih Rombel --</option>
                          {rombels.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.nama_rombel}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: GURU MAPEL ================= */}
      {activeTab === 'guru' && (
        <div className="space-y-5">
          {myGuruMapels.length === 0 ? (
            <div
              className="bg-white rounded-2xl p-8 text-center border"
              style={{ borderColor: RDM_THEME.border }}
            >
              <p className="font-semibold text-slate-700">
                Belum ada plotting mata pelajaran & rombel untuk akun Anda.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Silakan hubungi Admin/Operator untuk melakukan plotting mengajar di tab Data & Pengaturan.
              </p>
            </div>
          ) : (
            <>
              <div
                className="bg-white rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: RDM_THEME.border }}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-xs font-semibold text-slate-600">Mapel & Kelas:</label>
                  <select
                    value={selectedGmId}
                    onChange={(e) => setSelectedGmId(e.target.value)}
                    className="px-3 py-2 rounded-xl border text-sm font-medium bg-white"
                    style={{ borderColor: RDM_THEME.primaryBorder }}
                  >
                    {myGuruMapels.map((gm) => {
                      const mp = mapelList.find((m) => m.id === gm.mapel_id);
                      const rm = rombels.find((r) => r.id === gm.rombel_id);
                      return (
                        <option key={gm.id} value={gm.id}>
                          {mp?.nama_mapel || 'Mapel'} • Kelas {rm?.nama_rombel || '-'} (Bobot{' '}
                          {gm.bobot_sumatif_materi}/{gm.bobot_sas})
                        </option>
                      );
                    })}
                  </select>

                  {isLocked && (
                    <span
                      className="px-2.5 py-1 rounded-full text-xs font-semibold"
                      style={{ backgroundColor: RDM_THEME.roseBg, color: RDM_THEME.roseText }}
                    >
                      Terkunci
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleImportExcelFile}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isLocked}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-white border text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    style={{ borderColor: RDM_THEME.border }}
                  >
                    <Upload className="w-4 h-4" />
                    <span>Import .xlsx</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePullCbtScores}
                    disabled={isLocked}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition disabled:opacity-50"
                    style={{
                      backgroundColor: RDM_THEME.primarySoft,
                      color: RDM_THEME.primary,
                      borderColor: RDM_THEME.primaryBorder,
                    }}
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Tarik Nilai CBT</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportMapelExcel}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-white border text-slate-700 hover:bg-slate-50"
                    style={{ borderColor: RDM_THEME.border }}
                  >
                    <Download className="w-4 h-4" />
                    <span>Export .xlsx</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleLockGm}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-white border text-slate-700 hover:bg-slate-50"
                    style={{ borderColor: RDM_THEME.border }}
                  >
                    {isLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                    <span>{isLocked ? 'Buka Kunci' : 'Kunci Nilai'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveAllMapelScores}
                    disabled={saving || isLocked}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white disabled:opacity-50"
                    style={{ backgroundColor: RDM_THEME.primary }}
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'Menyimpan...' : 'Simpan Nilai & Capaian'}</span>
                  </button>
                </div>
              </div>

              {/* Kelola Tujuan Pembelajaran (TP) */}
              <div
                className="bg-white rounded-2xl p-4 border space-y-3"
                style={{ borderColor: RDM_THEME.border }}
              >
                <h3 className="font-bold text-sm" style={{ color: RDM_THEME.primaryDark }}>
                  Tujuan Pembelajaran (TP) Kurikulum Merdeka
                </h3>
                <form onSubmit={handleAddTp} className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    placeholder="Kode TP (misal: TP.1)"
                    value={newTp.kode_tp}
                    disabled={isLocked}
                    onChange={(e) => setNewTp({ ...newTp, kode_tp: e.target.value })}
                    className="sm:w-32 px-3 py-2 rounded-xl border text-sm disabled:bg-slate-100"
                    style={{ borderColor: RDM_THEME.border }}
                  />
                  <input
                    type="text"
                    placeholder="Deskripsi kompetensi tujuan pembelajaran..."
                    value={newTp.deskripsi_tp}
                    disabled={isLocked}
                    onChange={(e) => setNewTp({ ...newTp, deskripsi_tp: e.target.value })}
                    className="flex-1 px-3 py-2 rounded-xl border text-sm disabled:bg-slate-100"
                    style={{ borderColor: RDM_THEME.border }}
                  />
                  <button
                    type="submit"
                    disabled={saving || isLocked}
                    className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white disabled:opacity-50"
                    style={{ backgroundColor: RDM_THEME.primary }}
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah TP</span>
                  </button>
                </form>

                {gmTps.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {gmTps.map((tp) => (
                      <span
                        key={tp.id}
                        className="px-3 py-1 rounded-xl text-xs border"
                        style={{ backgroundColor: RDM_THEME.surfaceSoft, borderColor: RDM_THEME.border }}
                      >
                        <strong>{tp.kode_tp}:</strong> {tp.deskripsi_tp}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Tabel Input Nilai Siswa */}
              <div
                className="bg-white rounded-2xl border overflow-x-auto"
                style={{ borderColor: RDM_THEME.border }}
              >
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr style={{ backgroundColor: RDM_THEME.primarySoft, color: RDM_THEME.primaryDark }}>
                      <th className="p-3">No</th>
                      <th className="p-3">Nama Siswa</th>
                      {gmTps.map((tp) => (
                        <th key={tp.id} className="p-3 text-center min-w-[84px]" title={tp.deskripsi_tp}>
                          {tp.kode_tp}
                        </th>
                      ))}
                      <th className="p-3 text-center">SAS</th>
                      <th className="p-3 text-center">Nilai Rapor</th>
                      <th className="p-3 min-w-[260px]">Deskripsi Capaian (Otomatis)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gmStudents.map((stu, idx) => {
                      const na = nilaiAkhirMap[`${activeGm.id}_${stu.id}`] || {};
                      const tpScores = gmTps.map((tp) => ({
                        ...tp,
                        nilai: nilaiTpMap[`${tp.id}_${stu.id}`],
                      }));
                      const calc = hitungNilaiDanCapaian({
                        tpScores,
                        nilaiSas: na.nilai_sas ?? 0,
                        bobotMateri: activeGm.bobot_sumatif_materi,
                        bobotSas: activeGm.bobot_sas,
                        namaSiswa: stu.name,
                      });

                      return (
                        <tr key={stu.id} className="border-b align-top" style={{ borderColor: RDM_THEME.border }}>
                          <td className="p-3 text-slate-500">{idx + 1}</td>
                          <td className="p-3 font-medium">
                            <div>{stu.name}</div>
                            {na.sumber_sas === 'cbt_submission' && (
                              <span
                                className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold"
                                style={{ backgroundColor: RDM_THEME.sageBg, color: RDM_THEME.sageText }}
                              >
                                Nilai dari CBT
                              </span>
                            )}
                          </td>
                          {gmTps.map((tp) => (
                            <td key={tp.id} className="p-2 text-center">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                disabled={isLocked}
                                value={nilaiTpMap[`${tp.id}_${stu.id}`] ?? ''}
                                onChange={(e) => handleChangeTpScore(tp.id, stu.id, e.target.value)}
                                className="w-16 px-2 py-1.5 rounded-lg border text-center font-medium disabled:bg-slate-100"
                                style={{ borderColor: RDM_THEME.border }}
                              />
                            </td>
                          ))}
                          <td className="p-2 text-center">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              disabled={isLocked}
                              value={na.nilai_sas ?? ''}
                              onChange={(e) => handleChangeSasScore(stu.id, e.target.value)}
                              className="w-16 px-2 py-1.5 rounded-lg border text-center font-medium disabled:bg-slate-100"
                              style={{ borderColor: RDM_THEME.primaryBorder }}
                            />
                          </td>
                          <td className="p-3 text-center">
                            <span
                              className="inline-block px-2.5 py-1 rounded-xl font-bold text-sm"
                              style={{ backgroundColor: RDM_THEME.primarySoft, color: RDM_THEME.primary }}
                            >
                              {calc.nilai_rapor}
                            </span>
                          </td>
                          <td className="p-3 text-xs text-slate-600 leading-relaxed">
                            {calc.deskripsi_capaian}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================= TAB 3: WALI KELAS & CETAK RAPOR ================= */}
      {activeTab === 'walikelas' && isWaliKelas && (
        <div className="space-y-6">
          <div
            className="bg-white rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3 print:hidden"
            style={{ borderColor: RDM_THEME.border }}
          >
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-slate-600">Pilih Rombel:</label>
              <select
                value={selectedWaliRombelId}
                onChange={(e) => setSelectedWaliRombelId(e.target.value)}
                className="px-3 py-2 rounded-xl border text-sm font-medium bg-white"
                style={{ borderColor: RDM_THEME.primaryBorder }}
              >
                {rombels.map((r) => (
                  <option key={r.id} value={r.id}>
                    Kelas {r.nama_rombel}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setShowLeger((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold border"
                style={{
                  backgroundColor: showLeger ? RDM_THEME.primarySoft : '#FFFFFF',
                  color: RDM_THEME.primary,
                  borderColor: RDM_THEME.primaryBorder,
                }}
              >
                <Table2 className="w-4 h-4" />
                <span>{showLeger ? 'Sembunyikan Leger' : 'Lihat Leger Kelas'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportLegerExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold border bg-white text-slate-700 hover:bg-slate-50"
                style={{ borderColor: RDM_THEME.border }}
              >
                <Download className="w-4 h-4" />
                <span>Export Leger .xlsx</span>
              </button>

              <button
                type="button"
                onClick={handleSaveWalikelasBatch}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                style={{ backgroundColor: RDM_THEME.primary }}
              >
                <Save className="w-4 h-4" />
                <span>Simpan Absensi & Catatan</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border bg-white text-slate-700 hover:bg-slate-50"
                style={{ borderColor: RDM_THEME.border }}
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Rapor</span>
              </button>
            </div>
          </div>

          {/* Leger Nilai Seluruh Mata Pelajaran */}
          {showLeger && (
            <div
              className="bg-white rounded-2xl p-4 border space-y-3 print:hidden"
              style={{ borderColor: RDM_THEME.border }}
            >
              <h3 className="font-bold text-sm" style={{ color: RDM_THEME.primaryDark }}>
                Leger Nilai Rapor Kelas {selectedWaliRombelObj?.nama_rombel || '-'}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr style={{ backgroundColor: RDM_THEME.surfaceSoft, color: RDM_THEME.primaryDark }}>
                      <th className="p-2 border">No</th>
                      <th className="p-2 border">Nama Siswa</th>
                      {legerMapels.map((mp) => (
                        <th key={mp.id} className="p-2 border text-center">
                          {mp.kode_mapel || mp.nama_mapel}
                        </th>
                      ))}
                      <th className="p-2 border text-center">Rata-rata</th>
                    </tr>
                  </thead>
                  <tbody>
                    {waliStudents.map((stu, i) => {
                      let sum = 0;
                      return (
                        <tr key={stu.id} className="border-b" style={{ borderColor: RDM_THEME.border }}>
                          <td className="p-2 border text-center">{i + 1}</td>
                          <td className="p-2 border font-medium">{stu.name}</td>
                          {legerMapels.map((mp) => {
                            const gm = guruMapels.find(
                              (g) =>
                                String(g.mapel_id) === String(mp.id) &&
                                String(g.rombel_id) === String(selectedWaliRombelId)
                            );
                            const val = gm ? nilaiAkhirMap[`${gm.id}_${stu.id}`]?.nilai_rapor ?? 0 : 0;
                            sum += Number(val) || 0;
                            return (
                              <td key={mp.id} className="p-2 border text-center font-semibold">
                                {val}
                              </td>
                            );
                          })}
                          <td className="p-2 border text-center font-bold" style={{ color: RDM_THEME.primary }}>
                            {legerMapels.length > 0 ? (sum / legerMapels.length).toFixed(1) : '0.0'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tabel Absensi & Catatan Wali Kelas */}
          <div
            className="bg-white rounded-2xl border overflow-x-auto print:hidden"
            style={{ borderColor: RDM_THEME.border }}
          >
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr style={{ backgroundColor: RDM_THEME.primarySoft, color: RDM_THEME.primaryDark }}>
                  <th className="p-3">Siswa</th>
                  <th className="p-3 text-center">S</th>
                  <th className="p-3 text-center">I</th>
                  <th className="p-3 text-center">A</th>
                  <th className="p-3">Catatan Wali Kelas</th>
                  <th className="p-3">Keputusan Kenaikan / Kelulusan</th>
                </tr>
              </thead>
              <tbody>
                {waliStudents.map((stu) => {
                  const wk = walikelasMap[stu.id] || {};
                  return (
                    <tr key={stu.id} className="border-b" style={{ borderColor: RDM_THEME.border }}>
                      <td className="p-3 font-medium">{stu.name}</td>
                      <td className="p-2 text-center">
                        <input
                          type="number"
                          min="0"
                          value={wk.sakit ?? 0}
                          onChange={(e) => handleWalikelasFieldChange(stu.id, 'sakit', e.target.value)}
                          className="w-14 px-2 py-1 rounded-lg border text-center"
                          style={{ borderColor: RDM_THEME.border }}
                        />
                      </td>
                      <td className="p-2 text-center">
                        <input
                          type="number"
                          min="0"
                          value={wk.izin ?? 0}
                          onChange={(e) => handleWalikelasFieldChange(stu.id, 'izin', e.target.value)}
                          className="w-14 px-2 py-1 rounded-lg border text-center"
                          style={{ borderColor: RDM_THEME.border }}
                        />
                      </td>
                      <td className="p-2 text-center">
                        <input
                          type="number"
                          min="0"
                          value={wk.alpha ?? 0}
                          onChange={(e) => handleWalikelasFieldChange(stu.id, 'alpha', e.target.value)}
                          className="w-14 px-2 py-1 rounded-lg border text-center"
                          style={{ borderColor: RDM_THEME.border }}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={wk.catatan_walikelas ?? ''}
                          placeholder="Catatan perkembangan siswa..."
                          onChange={(e) =>
                            handleWalikelasFieldChange(stu.id, 'catatan_walikelas', e.target.value)
                          }
                          className="w-full min-w-[200px] px-2.5 py-1.5 rounded-lg border text-xs"
                          style={{ borderColor: RDM_THEME.border }}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={wk.keputusan_kenaikan ?? ''}
                          placeholder="Naik ke Kelas VIII / Lulus"
                          onChange={(e) =>
                            handleWalikelasFieldChange(stu.id, 'keputusan_kenaikan', e.target.value)
                          }
                          className="w-full min-w-[160px] px-2.5 py-1.5 rounded-lg border text-xs"
                          style={{ borderColor: RDM_THEME.border }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Input Ekstrakurikuler & Prestasi */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 print:hidden">
            <form
              onSubmit={handleAddEkskul}
              className="bg-white rounded-2xl p-4 border space-y-3"
              style={{ borderColor: RDM_THEME.border }}
            >
              <h3 className="font-bold text-sm" style={{ color: RDM_THEME.primaryDark }}>
                Tambah Nilai Ekstrakurikuler
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={newEkskul.student_id || selectedPrintStudentId}
                  onChange={(e) => setNewEkskul({ ...newEkskul, student_id: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  {waliStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Nama Ekstrakurikuler"
                  value={newEkskul.nama_ekskul}
                  onChange={(e) => setNewEkskul({ ...newEkskul, nama_ekskul: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
                <select
                  value={newEkskul.predikat}
                  onChange={(e) => setNewEkskul({ ...newEkskul, predikat: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  <option value="Sangat Baik">Sangat Baik</option>
                  <option value="Baik">Baik</option>
                  <option value="Cukup">Cukup</option>
                </select>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                  style={{ backgroundColor: RDM_THEME.primary }}
                >
                  <Plus className="w-4 h-4" />
                  <span>Simpan Ekskul</span>
                </button>
              </div>
            </form>

            <form
              onSubmit={handleAddPrestasi}
              className="bg-white rounded-2xl p-4 border space-y-3"
              style={{ borderColor: RDM_THEME.border }}
            >
              <h3 className="font-bold text-sm flex items-center gap-1.5" style={{ color: RDM_THEME.primaryDark }}>
                <Trophy className="w-4 h-4" />
                <span>Tambah Prestasi Siswa</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={newPrestasi.student_id || selectedPrintStudentId}
                  onChange={(e) => setNewPrestasi({ ...newPrestasi, student_id: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.border }}
                >
                  {waliStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Jenis (Akademik / Tahfidz / Olahraga)"
                  value={newPrestasi.jenis_prestasi}
                  onChange={(e) => setNewPrestasi({ ...newPrestasi, jenis_prestasi: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
                <input
                  type="text"
                  placeholder="Keterangan juara / tingkat lomba"
                  value={newPrestasi.keterangan}
                  onChange={(e) => setNewPrestasi({ ...newPrestasi, keterangan: e.target.value })}
                  className="px-3 py-2 rounded-xl border text-sm"
                  style={{ borderColor: RDM_THEME.border }}
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                  style={{ backgroundColor: RDM_THEME.primary }}
                >
                  <Plus className="w-4 h-4" />
                  <span>Simpan Prestasi</span>
                </button>
              </div>
            </form>
          </div>

          {/* Preview & Cetak Rapor Kurikulum Merdeka */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
              <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
                Pratinjau Lembar Rapor Siswa
              </h3>
              <select
                value={selectedPrintStudentId}
                onChange={(e) => setSelectedPrintStudentId(e.target.value)}
                className="px-3 py-2 rounded-xl border text-sm font-medium bg-white"
                style={{ borderColor: RDM_THEME.primaryBorder }}
              >
                {waliStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.rombel_nama || '-'})
                  </option>
                ))}
              </select>
            </div>

            <RaporPrintCard
              madrasah={madrasah}
              tahunAjaran={activeTaObj}
              student={studentForReport}
              waliKelasName={reportWaliKelasUser?.name || ''}
              rows={studentMapelReportRows}
              walikelas={walikelasMap[studentForReport?.id]}
              ekskuls={ekskulList.filter((e) => String(e.student_id) === String(studentForReport?.id))}
              prestasis={prestasiList.filter((p) => String(p.student_id) === String(studentForReport?.id))}
            />
          </div>
        </div>
      )}

      {/* ================= TAB 4: PROJEK P5RA ================= */}
      {activeTab === 'p5ra' && isWaliKelas && (
        <div className="space-y-5">
          <form
            onSubmit={handleAddProjek}
            className="bg-white rounded-2xl p-5 border space-y-3"
            style={{ borderColor: RDM_THEME.border }}
          >
            <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
              Tambah Projek P5RA (Profil Pelajar Pancasila & Rahmatan lil Alamin)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="Tema Projek"
                value={newProjek.tema}
                onChange={(e) => setNewProjek({ ...newProjek, tema: e.target.value })}
                className="px-3 py-2 rounded-xl border text-sm"
                style={{ borderColor: RDM_THEME.border }}
              />
              <input
                type="text"
                placeholder="Judul Projek"
                value={newProjek.judul_projek}
                onChange={(e) => setNewProjek({ ...newProjek, judul_projek: e.target.value })}
                className="px-3 py-2 rounded-xl border text-sm"
                style={{ borderColor: RDM_THEME.border }}
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
                style={{ backgroundColor: RDM_THEME.primary }}
              >
                <Plus className="w-4 h-4" />
                <span>Simpan Projek</span>
              </button>
            </div>
          </form>

          {projekList.length > 0 && (
            <div
              className="bg-white rounded-2xl p-5 border space-y-4"
              style={{ borderColor: RDM_THEME.border }}
            >
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-semibold text-slate-600">Pilih Projek:</label>
                <select
                  value={selectedProjekId}
                  onChange={(e) => setSelectedProjekId(e.target.value)}
                  className="px-3 py-2 rounded-xl border text-sm bg-white"
                  style={{ borderColor: RDM_THEME.primaryBorder }}
                >
                  {projekList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.judul_projek} ({p.tema})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2.5">
                {waliStudents.map((stu) => {
                  const existing = nilaiP5raMap[`${selectedProjekId}_${stu.id}`];
                  const curPred = existing?.nilai_dimensi?.[0]?.predikat || 'BSH';
                  return (
                    <div
                      key={stu.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border"
                      style={{ borderColor: RDM_THEME.border, backgroundColor: RDM_THEME.canvas }}
                    >
                      <span className="font-medium text-sm">{stu.name}</span>
                      <div className="flex items-center gap-2">
                        {P5RA_PREDIKAT.map((pred) => (
                          <button
                            key={pred}
                            type="button"
                            onClick={() =>
                              handleSaveP5raStudent(stu.id, pred, existing?.catatan_proses || '')
                            }
                            className="px-3 py-1 rounded-lg text-xs font-bold border transition"
                            style={
                              curPred === pred
                                ? {
                                    backgroundColor: RDM_THEME.primary,
                                    color: '#FFFFFF',
                                    borderColor: RDM_THEME.primary,
                                  }
                                : { backgroundColor: '#FFFFFF', borderColor: RDM_THEME.border }
                            }
                          >
                            {pred}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 5: KEPALA MADRASAH ================= */}
      {activeTab === 'kepsek' && (isKepsek || isAdmin) && (
        <div
          className="bg-white rounded-2xl p-5 border space-y-4"
          style={{ borderColor: RDM_THEME.border }}
        >
          <h3 className="font-bold text-base" style={{ color: RDM_THEME.primaryDark }}>
            Monitoring & Validasi Rapor Siswa
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr style={{ backgroundColor: RDM_THEME.primarySoft, color: RDM_THEME.primaryDark }}>
                  <th className="p-3">Nama Siswa</th>
                  <th className="p-3">Rombel</th>
                  <th className="p-3">Status Validasi</th>
                  <th className="p-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {enrichedStudents.map((stu) => {
                  const isVal = Boolean(walikelasMap[stu.id]?.is_validated_kepsek);
                  return (
                    <tr key={stu.id} className="border-b" style={{ borderColor: RDM_THEME.border }}>
                      <td className="p-3 font-medium">{stu.name}</td>
                      <td className="p-3">{stu.rombel_nama || '-'}</td>
                      <td className="p-3">
                        <span
                          className="px-2.5 py-1 rounded-full text-xs font-semibold"
                          style={
                            isVal
                              ? { backgroundColor: RDM_THEME.sageBg, color: RDM_THEME.sageText }
                              : { backgroundColor: RDM_THEME.amberBg, color: RDM_THEME.amberText }
                          }
                        >
                          {isVal ? 'Tervalidasi' : 'Menunggu Validasi'}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleValidasiKepsek(stu.id, isVal)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-white"
                          style={{ backgroundColor: isVal ? '#64748B' : RDM_THEME.primary }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isVal ? 'Batalkan' : 'Validasi Rapor'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 6: RAPOR SISWA ================= */}
      {activeTab === 'rapor_siswa' && isStudent && (
        <div className="space-y-4">
          <div className="flex justify-end print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white"
              style={{ backgroundColor: RDM_THEME.primary }}
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Rapor</span>
            </button>
          </div>
          <RaporPrintCard
            madrasah={madrasah}
            tahunAjaran={activeTaObj}
            student={studentForReport}
            waliKelasName={reportWaliKelasUser?.name || ''}
            rows={studentMapelReportRows}
            walikelas={walikelasMap[studentForReport?.id]}
            ekskuls={ekskulList.filter((e) => String(e.student_id) === String(studentForReport?.id))}
            prestasis={prestasiList.filter((p) => String(p.student_id) === String(studentForReport?.id))}
          />
        </div>
      )}
    </div>
  );
}

function RaporPrintCard({
  madrasah,
  tahunAjaran,
  student,
  waliKelasName = '',
  rows = [],
  walikelas = {},
  ekskuls = [],
  prestasis = [],
}) {
  if (!student) return null;

  return (
    <div
      className="bg-white rounded-2xl p-6 sm:p-8 border text-slate-800 space-y-6"
      style={{ borderColor: RDM_THEME.border }}
    >
      <div className="text-center border-b pb-4">
        <p className="text-xs uppercase tracking-wider font-semibold text-slate-500">
          Kementerian Agama Republik Indonesia • Kurikulum Merdeka
        </p>
        <h3 className="text-lg sm:text-xl font-bold mt-1" style={{ color: RDM_THEME.primaryDark }}>
          LAPORAN HASIL BELAJAR (RAPOR) — {madrasah?.nama_madrasah || 'MADRASAH'}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-left text-xs mt-4 bg-slate-50 p-3 rounded-xl">
          <div>
            <span className="text-slate-500">Nama Siswa:</span>{' '}
            <strong className="block text-sm">{student.name}</strong>
          </div>
          <div>
            <span className="text-slate-500">NIS / NISN:</span>{' '}
            <strong className="block text-sm">
              {student.nis || '-'} / {student.nisn || '-'}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Kelas / Rombel:</span>{' '}
            <strong className="block text-sm">{student.rombel_nama || student.class_name || '-'}</strong>
          </div>
          <div>
            <span className="text-slate-500">Tahun / Semester:</span>{' '}
            <strong className="block text-sm">
              {tahunAjaran ? `${tahunAjaran.tahun} (${tahunAjaran.semester})` : '-'}
            </strong>
          </div>
        </div>
      </div>

      {/* Tabel Nilai Intrakurikuler */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr style={{ backgroundColor: RDM_THEME.primarySoft, color: RDM_THEME.primaryDark }}>
              <th className="p-2.5 border">No</th>
              <th className="p-2.5 border">Mata Pelajaran</th>
              <th className="p-2.5 border text-center">Nilai Rapor</th>
              <th className="p-2.5 border">Capaian Kompetensi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan="4" className="p-4 text-center text-slate-500 border">
                  Belum ada rekap nilai rapor untuk siswa ini.
                </td>
              </tr>
            ) : (
              rows.map((r, i) => (
                <tr key={`${r.kode_mapel}_${i}`}>
                  <td className="p-2.5 border text-center">{i + 1}</td>
                  <td className="p-2.5 border font-medium">{r.nama_mapel}</td>
                  <td className="p-2.5 border text-center font-bold">{r.nilai_rapor}</td>
                  <td className="p-2.5 border text-xs leading-relaxed">{r.deskripsi_capaian}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Ekstrakurikuler, Prestasi & Kehadiran */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
        <div className="space-y-3">
          <div className="border rounded-xl p-3.5">
            <h4 className="font-bold mb-2" style={{ color: RDM_THEME.primaryDark }}>
              Ekstrakurikuler
            </h4>
            {ekskuls.length === 0 ? (
              <p className="text-slate-500 text-xs">Belum ada data ekstrakurikuler.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {ekskuls.map((ek) => (
                  <li key={ek.id}>
                    <strong>{ek.nama_ekskul}</strong> ({ek.predikat}) — {ek.keterangan}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border rounded-xl p-3.5">
            <h4 className="font-bold mb-2" style={{ color: RDM_THEME.primaryDark }}>
              Prestasi Siswa
            </h4>
            {prestasis.length === 0 ? (
              <p className="text-slate-500 text-xs">Belum ada catatan prestasi.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {prestasis.map((pr) => (
                  <li key={pr.id}>
                    <strong>{pr.jenis_prestasi}:</strong> {pr.keterangan}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="border rounded-xl p-3.5">
          <h4 className="font-bold mb-2" style={{ color: RDM_THEME.primaryDark }}>
            Kehadiran & Catatan Wali Kelas
          </h4>
          <p className="text-xs">
            Sakit: <strong>{walikelas?.sakit ?? 0}</strong> hari • Izin:{' '}
            <strong>{walikelas?.izin ?? 0}</strong> hari • Tanpa Keterangan:{' '}
            <strong>{walikelas?.alpha ?? 0}</strong> hari
          </p>
          <p className="text-xs mt-2 text-slate-700">
            <strong>Catatan:</strong> {walikelas?.catatan_walikelas || '-'}
          </p>
          {walikelas?.keputusan_kenaikan && (
            <p className="text-xs mt-2 font-semibold" style={{ color: RDM_THEME.primaryDark }}>
              Keputusan: {walikelas.keputusan_kenaikan}
            </p>
          )}
        </div>
      </div>

      {/* Tanda Tangan */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 text-center text-xs">
        <div>
          <p>Mengetahui,</p>
          <p className="font-semibold">Kepala Madrasah</p>
          <div className="h-14" />
          <p className="font-bold underline">{madrasah?.nama_kepsek || '..........................'}</p>
          <p>NIP. {madrasah?.nip_kepsek || '-'}</p>
        </div>
        <div>
          <p>
            {tahunAjaran?.tempat_rapor || 'Tempat'},{' '}
            {tahunAjaran?.tanggal_rapor || 'Tanggal'}
          </p>
          <p className="font-semibold">Wali Kelas</p>
          <div className="h-14" />
          <p className="font-bold underline">{waliKelasName || '..........................'}</p>
          <p>Wali Kelas {student.rombel_nama || student.class_name || ''}</p>
        </div>
      </div>
    </div>
  );
}
