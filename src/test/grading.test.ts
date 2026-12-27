import { describe, expect, it } from 'vitest';
import {
  buildSebConfigXml,
  computeLetterGrade,
  computeRemainingSeconds,
  evaluateObjectiveAnswer,
  filterObjectiveReviewItems,
  formatCountdown,
  formatDurationUntil,
  getExamScheduleState,
  getTimerWarningMilestone,
  getUploadedFilesFromAnswer,
  isObjectiveAnswerProvided,
  isQuestionAutoGradable,
  isTheoryImageFile,
  resolveObjectiveReviewItem,
  summarizeObjectiveReview,
  validateTheoryUploadFile,
} from '../lib/grading';
import type { ObjectiveReviewItem } from '../types/database';

describe('Objective Auto-Grading Engine', () => {
  it('grades MCQ correctly for matching and non-matching options', () => {
    expect(evaluateObjectiveAnswer('mcq', { optionId: 'b' }, { optionId: 'b' }, 2)).toEqual({
      isCorrect: true,
      score: 2,
    });
    expect(evaluateObjectiveAnswer('mcq', { optionId: 'b' }, { optionId: 'a' }, 2)).toEqual({
      isCorrect: false,
      score: 0,
    });
  });

  it('grades True/False correctly', () => {
    expect(
      evaluateObjectiveAnswer('true_false', { optionId: 'false' }, { optionId: 'false' }, 1),
    ).toEqual({ isCorrect: true, score: 1 });
    expect(
      evaluateObjectiveAnswer('true_false', { optionId: 'false' }, { optionId: 'true' }, 1),
    ).toEqual({ isCorrect: false, score: 0 });
  });

  it('grades Multiple-Select strictly regardless of option order', () => {
    expect(
      evaluateObjectiveAnswer(
        'multi_select',
        { optionIds: ['a', 'c', 'd'] },
        { optionIds: ['d', 'a', 'c'] },
        3,
      ),
    ).toEqual({ isCorrect: true, score: 3 });

    expect(
      evaluateObjectiveAnswer(
        'multi_select',
        { optionIds: ['a', 'c', 'd'] },
        { optionIds: ['a', 'c'] },
        3,
      ),
    ).toEqual({ isCorrect: false, score: 0 });
  });

  it('grades Fill-in-the-gap with case-insensitive and case-sensitive modes', () => {
    expect(
      evaluateObjectiveAnswer(
        'fill_blank',
        { acceptedAnswers: ['SELECT'], caseSensitive: false },
        { text: ' select ' },
        2,
      ),
    ).toEqual({ isCorrect: true, score: 2 });

    expect(
      evaluateObjectiveAnswer(
        'fill_blank',
        { acceptedAnswers: ['SELECT'], caseSensitive: true },
        { text: 'select' },
        2,
      ),
    ).toEqual({ isCorrect: false, score: 0 });
  });

  it('distinguishes auto-gradable objective questions from manual theory', () => {
    expect(isQuestionAutoGradable('mcq', { optionId: 'a' })).toBe(true);
    expect(isQuestionAutoGradable('true_false', { optionId: 'true' })).toBe(true);
    expect(isQuestionAutoGradable('fill_blank', { acceptedAnswers: ['ATP'] })).toBe(true);
    expect(isQuestionAutoGradable('multi_select', { optionIds: ['a', 'b'] })).toBe(true);
    expect(isQuestionAutoGradable('short_answer', { acceptedAnswers: ['ATP'] })).toBe(true);
    expect(isQuestionAutoGradable('short_answer', { rubric: 'Explain clearly' })).toBe(false);
    expect(isQuestionAutoGradable('theory', { rubric: '10 marks' })).toBe(false);
  });

  it('auto-grades short_answer when acceptedAnswers are provided', () => {
    expect(
      evaluateObjectiveAnswer('short_answer', { acceptedAnswers: ['ATP', 'Adenosine triphosphate'] }, { text: ' atp ' }, 3),
    ).toEqual({ isCorrect: true, score: 3 });
  });
});

describe('Letter Grade Calculation', () => {
  it('maps percentages to configured grade bands', () => {
    expect(computeLetterGrade(82).grade).toBe('A');
    expect(computeLetterGrade(68).grade).toBe('B');
    expect(computeLetterGrade(55).grade).toBe('C');
    expect(computeLetterGrade(42).grade).toBe('D');
    expect(computeLetterGrade(30).grade).toBe('F');
  });
});

describe('Server-Anchored Countdown Timer', () => {
  it('prevents client clock tampering via serverOffsetMs', () => {
    const serverNow = new Date('2026-12-07T10:00:00.000Z').getTime();
    const serverDeadline = '2026-12-07T10:30:00.000Z';
    // Suppose student turned local clock back by 1 hour:
    const tamperedClientNow = serverNow - 3600_000;
    const serverOffsetMs = serverNow - tamperedClientNow; // +3600_000 ms

    const remaining = computeRemainingSeconds(serverDeadline, serverOffsetMs, tamperedClientNow);
    expect(remaining).toBe(1800);
  });

  it('formats countdown cleanly with and without hours', () => {
    expect(formatCountdown(59)).toBe('00:59');
    expect(formatCountdown(600)).toBe('10:00');
    expect(formatCountdown(3665)).toBe('01:01:05');
  });

  it('triggers warnings at 10, 5, and 1 minute milestones once each', () => {
    const warned = new Set<number>();
    expect(getTimerWarningMilestone(600, warned)).toBe(600);
    warned.add(600);
    expect(getTimerWarningMilestone(599, warned)).toBeNull();

    expect(getTimerWarningMilestone(300, warned)).toBe(300);
    warned.add(300);

    expect(getTimerWarningMilestone(60, warned)).toBe(60);
    warned.add(60);
    expect(getTimerWarningMilestone(30, warned)).toBeNull();
  });
});

describe('Theory Script File Validation & SEB Config', () => {
  it('accepts valid PDF, DOC, DOCX up to 10 MB', () => {
    expect(
      validateTheoryUploadFile({
        name: 'physics-theory.pdf',
        type: 'application/pdf',
        size: 1024 * 500,
      }).valid,
    ).toBe(true);

    expect(
      validateTheoryUploadFile({
        name: 'essay.docx',
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size: 2048,
      }).valid,
    ).toBe(true);
  });

  it('rejects disallowed extensions and oversized files', () => {
    expect(
      validateTheoryUploadFile({
        name: 'malware.exe',
        type: 'application/octet-stream',
        size: 1000,
      }).valid,
    ).toBe(false);

    expect(
      validateTheoryUploadFile({
        name: 'huge.pdf',
        type: 'application/pdf',
        size: 15 * 1024 * 1024,
      }).valid,
    ).toBe(false);
  });

  it('accepts multiple image formats and resolves empty/generic MIME types by extension', () => {
    const jpg = validateTheoryUploadFile({
      name: 'page1.jpg',
      type: 'image/jpeg',
      size: 1024 * 200,
    });
    expect(jpg.valid).toBe(true);
    expect(jpg.resolvedMime).toBe('image/jpeg');

    const png = validateTheoryUploadFile({
      name: 'diagram.png',
      type: 'image/png',
      size: 1024 * 300,
    });
    expect(png.valid).toBe(true);

    const heic = validateTheoryUploadFile({
      name: 'handwritten.HEIC',
      type: '',
      size: 1024 * 400,
    });
    expect(heic.valid).toBe(true);
    expect(heic.resolvedMime).toBe('image/heic');

    const docxGeneric = validateTheoryUploadFile({
      name: 'script.docx',
      type: 'application/octet-stream',
      size: 4096,
    });
    expect(docxGeneric.valid).toBe(true);
    expect(docxGeneric.resolvedMime).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );

    const docxMobileZip = validateTheoryUploadFile({
      name: 'mobile-essay.docx',
      type: 'application/zip',
      size: 8192,
    });
    expect(docxMobileZip.valid).toBe(true);
    expect(docxMobileZip.resolvedMime).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );

    const pdfMobileXpdf = validateTheoryUploadFile({
      name: 'scan.PDF',
      type: 'application/x-pdf',
      size: 16384,
    });
    expect(pdfMobileXpdf.valid).toBe(true);
    expect(pdfMobileXpdf.resolvedMime).toBe('application/pdf');

    const docMobileWps = validateTheoryUploadFile({
      name: 'answer.doc',
      type: 'application/wps-office.doc',
      size: 4096,
    });
    expect(docMobileWps.valid).toBe(true);
    expect(docMobileWps.resolvedMime).toBe('application/msword');

    expect(isTheoryImageFile({ name: 'page1.jpg', mime: 'image/jpeg' })).toBe(true);
    expect(isTheoryImageFile({ name: 'script.pdf', mime: 'application/pdf' })).toBe(false);
  });

  it('extracts both legacy single-file and multi-file attachments from student answers', () => {
    expect(
      getUploadedFilesFromAnswer({
        uploaded_file_path: 'u1/a1/q1/legacy.pdf',
        uploaded_file_name: 'legacy.pdf',
        uploaded_file_mime: 'application/pdf',
        uploaded_file_size: 1234,
      }),
    ).toEqual([
      {
        path: 'u1/a1/q1/legacy.pdf',
        name: 'legacy.pdf',
        mime: 'application/pdf',
        size: 1234,
      },
    ]);

    expect(
      getUploadedFilesFromAnswer({
        answer_json: {
          uploadedFiles: [
            { path: 'p1', name: 'page1.jpg', mime: 'image/jpeg', size: 100 },
            { path: 'p2', name: 'page2.png', mime: 'image/png', size: 200 },
            { path: 'p3', name: 'page3.webp', mime: 'image/webp', size: 300 },
          ],
        },
      }),
    ).toHaveLength(3);
  });

  it('generates valid Safe Exam Browser plist XML', () => {
    const xml = buildSebConfigXml({
      examTitle: 'Maths & Physics Mock',
      startUrl: 'https://exampro.vercel.app/student/exams/123/start',
    });
    expect(xml).toContain('<key>startURL</key>');
    expect(xml).toContain('Maths &amp; Physics Mock');
    expect(xml).toContain('<key>allowSwitchToApplications</key>');
  });
});

describe('Exam Schedule Lock Until Start Time', () => {
  it('locks exams before start time even if local clock is tampered forward', () => {
    const serverNowMs = new Date('2026-12-12T08:00:00.000Z').getTime();
    const tamperedClientNowMs = new Date('2026-12-12T11:00:00.000Z').getTime();
    const serverOffsetMs = serverNowMs - tamperedClientNowMs; // -3 hours

    const state = getExamScheduleState(
      '2026-12-12T09:00:00.000Z',
      '2026-12-12T12:00:00.000Z',
      serverOffsetMs,
      tamperedClientNowMs,
    );

    expect(state.phase).toBe('locked_before_start');
    expect(state.secondsUntilStart).toBe(3600);
    expect(formatDurationUntil(state.secondsUntilStart)).toBe('01:00:00');
  });

  it('unlocks when server time reaches start_time and closes at end_time', () => {
    const openState = getExamScheduleState(
      '2026-12-12T09:00:00.000Z',
      '2026-12-12T12:00:00.000Z',
      0,
      new Date('2026-12-12T09:30:00.000Z').getTime(),
    );
    expect(openState.phase).toBe('open');

    const closedState = getExamScheduleState(
      '2026-12-12T09:00:00.000Z',
      '2026-12-12T12:00:00.000Z',
      0,
      new Date('2026-12-12T12:00:00.000Z').getTime(),
    );
    expect(closedState.phase).toBe('closed');
  });
});

describe('Objective Answer Review Helpers', () => {
  const sampleItems: ObjectiveReviewItem[] = [
    {
      question_id: 'q1',
      order_index: 1,
      question_type: 'mcq',
      prompt: 'Which enzyme synthesizes ATP?',
      options: [
        { id: 'a', text: 'ATP synthase' },
        { id: 'b', text: 'Hexokinase' },
      ],
      marks: 2,
      student_answer: { optionId: 'a' },
      correct_answer: { optionId: 'a' },
      explanation: 'ATP synthase couples proton gradient to ATP production.',
      is_correct: true,
      objective_score: 2,
    },
    {
      question_id: 'q2',
      order_index: 2,
      question_type: 'multi_select',
      prompt: 'Select purine bases.',
      options: [
        { id: 'a', text: 'Adenine' },
        { id: 'b', text: 'Guanine' },
        { id: 'c', text: 'Cytosine' },
      ],
      marks: 3,
      student_answer: { optionIds: ['a', 'c'] },
      correct_answer: { optionIds: ['a', 'b'] },
      explanation: '',
      is_correct: false,
      objective_score: 0,
    },
    {
      question_id: 'q3',
      order_index: 3,
      question_type: 'fill_blank',
      prompt: 'Glycolysis occurs in the ____.',
      options: [],
      marks: 2,
      student_answer: { text: '   ' },
      correct_answer: { acceptedAnswers: ['cytoplasm', 'cytosol'], caseSensitive: false },
      explanation: '',
      is_correct: false,
      objective_score: 0,
    },
    {
      question_id: 'q4',
      order_index: 4,
      question_type: 'short_answer',
      prompt: 'Full name of ATP?',
      options: [],
      marks: 3,
      student_answer: { text: 'adenosine triphosphate' },
      correct_answer: { acceptedAnswers: ['Adenosine triphosphate'], caseSensitive: false },
      explanation: '',
      is_correct: null,
      objective_score: null,
    },
  ];

  it('detects whether objective answers were provided', () => {
    expect(isObjectiveAnswerProvided('mcq', { optionId: 'a' })).toBe(true);
    expect(isObjectiveAnswerProvided('mcq', {})).toBe(false);
    expect(isObjectiveAnswerProvided('multi_select', { optionIds: ['a'] })).toBe(true);
    expect(isObjectiveAnswerProvided('multi_select', { optionIds: [] })).toBe(false);
    expect(isObjectiveAnswerProvided('fill_blank', { text: '  ' })).toBe(false);
    expect(isObjectiveAnswerProvided('short_answer', { text: 'ATP' })).toBe(true);
  });

  it('resolves review status and falls back to evaluation when server fields are null', () => {
    expect(resolveObjectiveReviewItem(sampleItems[0]).status).toBe('correct');
    expect(resolveObjectiveReviewItem(sampleItems[1]).status).toBe('wrong');
    expect(resolveObjectiveReviewItem(sampleItems[2]).status).toBe('unanswered');
    expect(resolveObjectiveReviewItem(sampleItems[3])).toEqual({
      isAnswered: true,
      isCorrect: true,
      score: 3,
      maxMarks: 3,
      status: 'correct',
    });
  });

  it('summarizes and filters objective review items accurately', () => {
    expect(summarizeObjectiveReview(sampleItems)).toEqual({
      total: 4,
      correct: 2,
      wrong: 1,
      unanswered: 1,
      score: 5,
      maxScore: 10,
      percentage: 50,
    });

    expect(filterObjectiveReviewItems(sampleItems, 'all')).toHaveLength(4);
    expect(filterObjectiveReviewItems(sampleItems, 'correct').map((i) => i.question_id)).toEqual([
      'q1',
      'q4',
    ]);
    expect(filterObjectiveReviewItems(sampleItems, 'wrong').map((i) => i.question_id)).toEqual([
      'q2',
    ]);
    expect(
      filterObjectiveReviewItems(sampleItems, 'unanswered').map((i) => i.question_id),
    ).toEqual(['q3']);
  });
});
