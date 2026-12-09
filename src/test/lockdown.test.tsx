import { describe, expect, it, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useExamLockdown } from '../hooks/useExamLockdown';
import { AuthProvider } from '../contexts/AuthContext';
import { LoginPage } from '../pages/AuthPages';
import { ExamEnginePage } from '../pages/student/ExamEnginePage';

function LockdownHarness({
  onViolation,
}: {
  onViolation: (type: string, desc: string) => void;
}) {
  useExamLockdown({
    enabled: true,
    requireFullscreen: true,
    disableCopyPaste: true,
    isSubmitting: false,
    onViolation: (t, d) => onViolation(t, d),
  });
  return <div data-testid="exam-surface">Exam Surface</div>;
}

describe('Strict Examination Lockdown Hook', () => {
  it('detects context menu, copy/paste, and window blur violations', () => {
    const spy = vi.fn();
    const { getByTestId } = render(<LockdownHarness onViolation={spy} />);

    fireEvent.contextMenu(getByTestId('exam-surface'));
    expect(spy).toHaveBeenCalledWith('context_menu', expect.any(String));

    fireEvent.copy(getByTestId('exam-surface'));
    expect(spy).toHaveBeenCalledWith('copy_paste_attempt', expect.any(String));

    fireEvent.blur(window);
    expect(spy).toHaveBeenCalledWith('window_blur', expect.any(String));
  });
});

describe('Auth Login Page', () => {
  it('renders Sign In form with email and password inputs', () => {
    const { getByLabelText, getByRole } = render(
      <MemoryRouter>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(getByLabelText(/email address/i)).toBeInTheDocument();
    expect(getByLabelText(/password/i)).toBeInTheDocument();
    expect(getByRole('button', { name: /sign in/i })).toBeInTheDocument();
  });
});

describe('ExamEnginePage UI & Navigation', () => {
  it('renders exam title, timer, questions, and navigates between MCQ and Theory', () => {
    const now = Date.now();
    const bootstrapData = {
      serverTime: new Date(now).toISOString(),
      attempt: {
        id: 'att-1',
        exam_id: 'ex-1',
        student_id: 'stu-1',
        attempt_number: 1,
        status: 'in_progress',
        started_at: new Date(now).toISOString(),
        server_deadline: new Date(now + 30 * 60_000).toISOString(),
        submitted_at: null,
        question_order: ['q-1', 'q-2'],
        option_orders: {},
        violation_count: 0,
        is_flagged: false,
        flag_reason: null,
        created_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      },
      exam: {
        id: 'ex-1',
        title: 'Physics Mock Exam',
        description: '',
        instructions: '',
        duration_minutes: 30,
        total_marks: 12,
        pass_mark: 6,
        strict_mode_enabled: false,
        max_violations: 3,
        violation_action: 'auto_submit',
        require_fullscreen: false,
        disable_copy_paste: false,
        seb_enabled: false,
      },
      questions: [
        {
          question_id: 'q-1',
          order_index: 1,
          question_type: 'mcq',
          prompt: 'What is the SI unit of Force?',
          options: [
            { id: 'a', text: 'Newton' },
            { id: 'b', text: 'Joule' },
          ],
          marks: 2,
          allow_file_upload: false,
        },
        {
          question_id: 'q-2',
          order_index: 2,
          question_type: 'theory',
          prompt: 'Derive the equation of motion v = u + at.',
          options: [],
          marks: 10,
          allow_file_upload: true,
        },
      ],
      answers: [],
    };

    const { getByText, getByTestId, getByRole } = render(
      <MemoryRouter initialEntries={[{ pathname: '/student/attempt/att-1', state: { bootstrapData } }]}>
        <AuthProvider>
          <Routes>
            <Route path="/student/attempt/:attemptId" element={<ExamEnginePage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(getByText('Physics Mock Exam')).toBeInTheDocument();
    expect(getByTestId('exam-timer')).toBeInTheDocument();
    expect(getByText('Question 1 of 2')).toBeInTheDocument();
    expect(getByText('Newton')).toBeInTheDocument();

    fireEvent.click(getByRole('button', { name: /next/i }));
    expect(getByText('Question 2 of 2')).toBeInTheDocument();
    expect(getByText(/Method 1: Rich Text Answer Editor/i)).toBeInTheDocument();
    expect(getByText(/Method 2: Upload Written Script/i)).toBeInTheDocument();
  });
});
