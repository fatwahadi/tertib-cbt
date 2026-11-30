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

// Helper: Distribusi bobot skala 100 secara terpisah untuk masing-masing kategori (Objektif = 100, Esai = 100)
export const normalizeQuestionsScale100 = (questionList) => {
  if (!Array.isArray(questionList) || questionList.length === 0) return [];

  const autoQs = questionList.filter((q) => q.type !== 'ESAI');
  const essayQs = questionList.filter((q) => q.type === 'ESAI');

  const calcCentsList = (count) => {
    if (count === 0) return [];
    const base = Math.floor(10000 / count);
    const rem = 10000 % count;
    return Array.from({ length: count }, (_, i) => Number(((base + (i < rem ? 1 : 0)) / 100).toFixed(2)));
  };

  const autoPointsList = calcCentsList(autoQs.length);
  const essayPointsList = calcCentsList(essayQs.length);

  let aIdx = 0;
  let eIdx = 0;
  return questionList.map((q) => {
    if (q.type === 'ESAI') {
      const pts = essayPointsList[eIdx++];
      return { ...q, points: pts };
    }
    const pts = autoPointsList[aIdx++];
    return { ...q, points: pts };
  });
};

// Helper: Hitung Poin Otomatis untuk 1 Butir Soal (PG Tunggal/Ganda, BS Tunggal/Tabel, MENJODOHKAN)
export const calculateAutoQuestionScore = (q, studentAnswer) => {
  const pts = Number(q.points) || 10;

  if (q.type === 'PG') {
    const validKeys = getPGCorrectAnswers(q);
    if (validKeys.length === 0 || !studentAnswer) return 0;

    const chosenList = Array.isArray(studentAnswer)
      ? [...new Set(studentAnswer.filter(Boolean))]
      : [studentAnswer];

    if (chosenList.length === 0) return 0;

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

// Helper Pusat: Hitung Nilai Objektif (Skala 100), Nilai Esai (Skala 100), dan Nilai Akhir (60% Objektif + 40% Esai)
export const calculateExamScores = (questions, answers = {}, essayDetail = {}, isEssayGraded = false) => {
  const normalizedQs = normalizeQuestionsScale100(questions || []);
  const autoQs = normalizedQs.filter((q) => q.type !== 'ESAI');
  const essayQs = normalizedQs.filter((q) => q.type === 'ESAI');

  let autoRaw = 0;
  autoQs.forEach((q) => {
    autoRaw += calculateAutoQuestionScore(q, answers?.[q.id]);
  });
  const pgScore = autoQs.length > 0 ? Number(Math.min(100, autoRaw).toFixed(2)) : 0;

  let essayRaw = 0;
  if (essayQs.length > 0) {
    essayQs.forEach((q) => {
      const maxPts = Number(q.points) || 0;
      const val = Number(essayDetail?.[q.id]);
      const safeVal = Number.isFinite(val) ? Math.min(maxPts, Math.max(0, val)) : 0;
      essayRaw += safeVal;
    });
  } else if (essayDetail && essayDetail._manual_essay !== undefined) {
    const manualVal = Number(essayDetail._manual_essay);
    essayRaw = Number.isFinite(manualVal) ? Math.min(100, Math.max(0, manualVal)) : 0;
  }
  const essayScore = Number(Math.min(100, essayRaw).toFixed(2));

  let totalScore = 0;
  if (autoQs.length > 0 && essayQs.length > 0) {
    if (isEssayGraded) {
      // Nilai Final Gabungan: 60% Objektif + 40% Esai
      totalScore = Math.min(100, Math.round(pgScore * 0.6 + essayScore * 0.4));
    } else {
      // Nilai Sementara sebelum Esai dikoreksi: tampilkan nilai murni Objektif skala 100
      totalScore = Math.min(100, Math.round(pgScore));
    }
  } else if (autoQs.length > 0) {
    totalScore = Math.min(100, Math.round(pgScore));
  } else if (essayQs.length > 0) {
    totalScore = isEssayGraded ? Math.min(100, Math.round(essayScore)) : 0;
  }

  return {
    normalizedQuestions: normalizedQs,
    hasAuto: autoQs.length > 0,
    hasEssay: essayQs.length > 0,
    pgScore,
    essayScore,
    totalScore,
  };
};
