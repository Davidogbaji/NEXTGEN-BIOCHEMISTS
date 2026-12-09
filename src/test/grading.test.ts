import { describe, expect, it } from 'vitest';
import {
  buildSebConfigXml,
  computeLetterGrade,
  computeRemainingSeconds,
  evaluateObjectiveAnswer,
  formatCountdown,
  getTimerWarningMilestone,
  validateTheoryUploadFile,
} from '../lib/grading';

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
