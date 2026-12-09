import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ExamResult } from '../types/database';

export function exportResultsToExcel(results: ExamResult[], filename = 'nextgen-biochemists-results.xlsx') {
  const rows = results.map((r, index) => ({
    '#': index + 1,
    'Student Name': r.profiles?.full_name ?? 'N/A',
    'Student ID': r.profiles?.student_code ?? '—',
    Email: r.profiles?.email ?? '—',
    Examination: r.exams?.title ?? '—',
    Subject: r.exams?.subjects?.name ?? '—',
    Score: r.total_score,
    'Max Marks': r.max_score,
    'Percentage (%)': r.percentage,
    Grade: r.grade,
    Status: r.passed ? 'PASSED' : 'FAILED',
    Remarks: r.remarks,
    Published: r.is_published ? 'Yes' : 'No',
    'Published At': r.published_at ? new Date(r.published_at).toLocaleString() : '—',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Examination Results');
  XLSX.writeFile(workbook, filename);
}

export function exportResultsToPdf(
  results: ExamResult[],
  title = 'NEXTGEN BIOCHEMISTS — Examination Results Report',
  filename = 'nextgen-biochemists-results.pdf',
) {
  const doc = new jsPDF({ orientation: 'landscape' });

  doc.setFillColor(15, 27, 61); // Navy Blue header
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(title, 14, 14);
  doc.setFontSize(9);
  doc.text(`Generated: ${new Date().toLocaleString()}  |  Total Records: ${results.length}`, 14, 21);

  const tableRows = results.map((r, index) => [
    String(index + 1),
    r.profiles?.full_name ?? 'N/A',
    r.profiles?.student_code ?? '—',
    r.exams?.title ?? '—',
    r.exams?.subjects?.name ?? '—',
    `${r.total_score} / ${r.max_score}`,
    `${r.percentage}%`,
    r.grade,
    r.passed ? 'PASS' : 'FAIL',
    r.is_published ? 'Published' : 'Draft',
  ]);

  autoTable(doc, {
    startY: 32,
    head: [
      ['#', 'Student Name', 'Student ID', 'Examination', 'Subject', 'Score', '%', 'Grade', 'Outcome', 'Visibility'],
    ],
    body: tableRows,
    styles: { fontSize: 8.5, cellPadding: 3 },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(filename);
}

export function exportSingleResultSlipPdf(result: ExamResult, institutionName = 'Nextgen Biochemists') {
  const doc = new jsPDF();

  doc.setFillColor(15, 27, 61);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text(institutionName, 16, 16);
  doc.setFontSize(11);
  doc.text('OFFICIAL EXAMINATION RESULT SLIP', 16, 26);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  const details = [
    ['Student Name', result.profiles?.full_name ?? 'N/A'],
    ['Student Code', result.profiles?.student_code ?? '—'],
    ['Email Address', result.profiles?.email ?? '—'],
    ['Examination', result.exams?.title ?? '—'],
    ['Subject', result.exams?.subjects?.name ?? '—'],
    ['Score Obtained', `${result.total_score} / ${result.max_score}`],
    ['Percentage', `${result.percentage}%`],
    ['Grade', result.grade],
    ['Result Status', result.passed ? 'PASSED' : 'FAILED'],
    ['Tutor Remarks', result.remarks || '—'],
    ['Published On', result.published_at ? new Date(result.published_at).toLocaleString() : '—'],
  ];

  autoTable(doc, {
    startY: 44,
    body: details,
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 4 },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 55 },
      1: { cellWidth: 120 },
    },
  });

  doc.save(`result-slip-${result.id.slice(0, 8)}.pdf`);
}
