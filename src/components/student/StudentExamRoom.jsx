const submitExamToDatabase = async (forcedReason = null, latestViolations = violationsRef.current) => {
    if (isFinishedRef.current) return;
    isFinishedRef.current = true;
    setSubmitting(true);

    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch (e) {}

    // Normalisasi seluruh soal ke skala maksimal 100
    const rawQuestions = exam.questions || [];
    const essayQs = rawQuestions.filter((q) => q.type === 'ESAI');
    const autoQs = rawQuestions.filter((q) => q.type !== 'ESAI');
    const hasEssay = essayQs.length > 0;

    const totalEssayPoints = essayQs.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
    const remainingForAuto = Math.max(0, 100 - totalEssayPoints);

    const totalAutoCents = Math.round(remainingForAuto * 100);
    const baseCents = autoQs.length > 0 ? Math.floor(totalAutoCents / autoQs.length) : 0;
    const remainderCents = autoQs.length > 0 ? totalAutoCents % autoQs.length : 0;

    let autoIdx = 0;
    let autoEarned = 0;

    rawQuestions.forEach((q) => {
      if (q.type !== 'ESAI') {
        const ptsCents = baseCents + (autoIdx < remainderCents ? 1 : 0);
        autoIdx += 1;
        const normalizedQ = { ...q, points: Number((ptsCents / 100).toFixed(2)) };
        autoEarned += calculateAutoQuestionScore(normalizedQ, answersRef.current[q.id]);
      }
    });

    const cappedAutoScore = Number(Math.min(100, autoEarned).toFixed(2));
    const initialScore = Math.min(100, Math.round(cappedAutoScore));

    const payload = {
      exam_id: exam.id,
      student_id: student.id,
      answers: answersRef.current,
      pg_score: cappedAutoScore,
      essay_score: 0,
      total_score: initialScore,
      is_essay_graded: !hasEssay,
      status: forcedReason ? 'terminated' : 'completed',
      termination_reason: forcedReason,
      violations: latestViolations,
      allow_retake: false,
      submitted_at: new Date().toISOString(),
    };

    localStorage.setItem(`ujianguard_final_${exam.id}_${student.id}`, JSON.stringify(payload));
    await retrySubmitPayload(payload);
  };
