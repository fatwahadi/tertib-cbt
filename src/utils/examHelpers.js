// Helper: Generate Token Unik 6 Karakter
export const generateToken = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let token = '';
  for (let i = 0; i < 6; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return token;
};

// Helper: Normalisasi Kunci Jawaban PG (mendukung 1 kunci string maupun >1 kunci array)
export const getPGCorrectAnswers = (q) => {
  if (!q || !q.correctAnswer) return [];
  if (Array.isArray(q.correctAnswer)) {
    return q.correctAnswer.filter(Boolean);
  }
  return [q.correctAnswer];
};

// Helper: Hitung Poin Otomatis untuk 1 Butir Soal (PG Tunggal/Ganda, BS Tunggal/Tabel, MENJODOHKAN)
export const calculateAutoQuestionScore = (q, studentAnswer) => {
  const pts = Number(q.points) || 10;

  if (q.type === 'PG') {
    const validKeys = getPGCorrectAnswers(q);
    if (validKeys.length === 0 || !studentAnswer) return 0;

    // Normalisasi jawaban siswa ke bentuk array unik
    const chosenList = Array.isArray(studentAnswer)
      ? [...new Set(studentAnswer.filter(Boolean))]
      : [studentAnswer];

    if (chosenList.length === 0) return 0;

    // Aturan: Semua opsi yang dipilih siswa harus termasuk di dalam kunci jawaban yang benar
    // (Memilih 1 kunci benar saja = BENAR, memilih semua kunci benar = BENAR, ada 1 saja opsi salah = SALAH)
    const allChosenAreValid = chosenList.every((ans) => validKeys.includes(ans));
    return allChosenAreValid ? pts : 0;
  }

  if (q.type === 'BS') {
    if (Array.isArray(q.statements) && q.statements.length > 0) {
      if (!studentAnswer || typeof studentAnswer !== 'object') return 0;
      let correctCount = 0;
      q.statements.forEach((st, idx) => {
        if (studentAnswer[idx] && studentAnswer[idx] === st.answer) {
          correctCount += 1;
        }
      });
      return Number(((correctCount / q.statements.length) * pts).toFixed(2));
    }
    return studentAnswer === q.correctAnswer ? pts : 0;
  }

  if (q.type === 'MENJODOHKAN') {
    const pairs = q.pairs || [];
    if (pairs.length === 0 || !studentAnswer || typeof studentAnswer !== 'object') return 0;
    let correctCount = 0;
    pairs.forEach((pair, idx) => {
      if (studentAnswer[idx] && studentAnswer[idx] === pair.right) {
        correctCount += 1;
      }
    });
    return Number(((correctCount / pairs.length) * pts).toFixed(2));
  }

  return 0;
};
