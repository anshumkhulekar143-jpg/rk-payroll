import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ParsedPayrollRow } from './excelPayrollParser';
import { BranchLocation } from './statutoryEngine';
import { PLATFORM_BRANDING } from '../../config/brandConfig';

export interface BranchRegistrationConfig {
  unitLabel: string;
  addressLine: string;
  pfEstablishmentCode?: string;
  esicEmployerCode?: string;
}

export interface CompanyBranding {
  companyName: string;
  panOrTan?: string;
  branches: Record<BranchLocation, BranchRegistrationConfig>;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatInr(amount: number): string {
  return `Rs. ${amount.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function drawPayslipOnPage(doc: jsPDF, row: ParsedPayrollRow, branding: CompanyBranding): void {
  const { rawInput, result } = row;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const monthLabel = `${MONTH_NAMES[rawInput.wageMonth - 1] ?? rawInput.wageMonth} ${rawInput.wageYear}`;

  const branchKey: BranchLocation = result.branchLocation ?? 'SAMBHAJI_NAGAR';
  const activeBranch = branding.branches[branchKey];

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, 12, contentWidth, 29, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(branding.companyName.toUpperCase(), margin + 5, 20);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(56, 189, 248);
  doc.text(`UNIT: ${activeBranch.unitLabel.toUpperCase()}`, margin + 5, 25.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(activeBranch.addressLine, margin + 5, 30.5);

  const regCodes = [
    activeBranch.pfEstablishmentCode ? `PF Code: ${activeBranch.pfEstablishmentCode}` : '',
    activeBranch.esicEmployerCode ? `ESIC Code: ${activeBranch.esicEmployerCode}` : '',
    branding.panOrTan ? `TAN/PAN: ${branding.panOrTan}` : '',
  ].filter(Boolean).join('  |  ');

  if (regCodes) {
    doc.text(regCodes, margin + 5, 36);
  }

  doc.setTextColor(56, 189, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('PAYSLIP', pageWidth - margin - 5, 20, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.text(monthLabel.toUpperCase(), pageWidth - margin - 5, 26, { align: 'right' });

  // Employee Metadata Grid (Posting Unit removed)
  const stateLabel = result.stateCode === 'UK' ? 'Uttarakhand (UK)' : 'Maharashtra (MH)';
  autoTable(doc, {
    startY: 45,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5, lineColor: [203, 213, 225], textColor: [30, 41, 59] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 34 },
      1: { cellWidth: 57 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 34 },
      3: { cellWidth: 57 },
    },
    body: [
      ['Employee Name', result.memberName, 'Employee ID', rawInput.employeeId],
      ['EPFO UAN', result.uan || 'Not Applicable', 'State Rule', stateLabel],
      ['ESIC IP No.', rawInput.esicIpNumber || 'Not Applicable', 'Month Days', String(rawInput.daysInMonth)],
      ['Paid Days', String(rawInput.paidDays), 'NCP Days', String(result.ncpDays)],
    ],
  });

  // Earnings & Deductions Table
  const earningsList: Array<[string, string]> = [
    ['Basic Wages', formatInr(rawInput.earnedBasic)],
    ['Dearness Allowance (DA)', formatInr(rawInput.earnedDa)],
    ['House Rent Allowance (HRA)', formatInr(rawInput.earnedHra)],
    ['Special / Other Allowance', formatInr(rawInput.earnedSpecialAllowance)],
  ];
  if (rawInput.overtimeWages > 0) earningsList.push(['Overtime Wages', formatInr(rawInput.overtimeWages)]);

  const deductionsList: Array<[string, string]> = [
    ['Employee PF (12%)', formatInr(result.empPf)],
    ['Employee ESIC (0.75%)', formatInr(result.empEsic)],
    ['Professional Tax (PT)', formatInr(result.pt)],
    ['Labour Welfare Fund (LWF)', formatInr(result.empLwf)],
  ];
  if (result.tds > 0) deductionsList.push(['Income Tax (TDS)', formatInr(result.tds)]);
  if (result.otherDeductions > 0) deductionsList.push(['Other Deductions', formatInr(result.otherDeductions)]);

  const maxRows = Math.max(earningsList.length, deductionsList.length);
  const combinedBody: string[][] = [];
  for (let i = 0; i < maxRows; i++) {
    const [eLabel, eVal] = earningsList[i] ?? ['', ''];
    const [dLabel, dVal] = deductionsList[i] ?? ['', ''];
    combinedBody.push([eLabel, eVal, dLabel, dVal]);
  }
  combinedBody.push(['GROSS EARNINGS (A)', formatInr(result.totalEarnings), 'TOTAL DEDUCTIONS (B)', formatInr(result.totalDeductions)]);

  const afterMetaY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  autoTable(doc, {
    startY: afterMetaY + 5,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.8, lineColor: [203, 213, 225], textColor: [30, 41, 59] },
    columnStyles: {
      0: { cellWidth: 58 },
      1: { cellWidth: 33, halign: 'right' },
      2: { cellWidth: 58 },
      3: { cellWidth: 33, halign: 'right' },
    },
    head: [['EARNINGS', 'AMOUNT', 'STATUTORY DEDUCTIONS', 'AMOUNT']],
    body: combinedBody,
    didParseCell: (hookData) => {
      if (hookData.row.index === combinedBody.length - 1) {
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.fillColor = [241, 245, 249];
      }
    },
  });

  const afterTableY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const netBoxY = afterTableY + 6;

  doc.setFillColor(236, 254, 255);
  doc.setDrawColor(6, 182, 212);
  doc.roundedRect(margin, netBoxY, contentWidth, 14, 2, 2, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('NET SALARY PAYABLE (A - B):', margin + 4, netBoxY + 9);

  doc.setFontSize(12);
  doc.setTextColor(8, 145, 178);
  doc.text(formatInr(result.netPayable), pageWidth - margin - 4, netBoxY + 9, { align: 'right' });

  const footerY = netBoxY + 24;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Computer-generated statutory payslip. No signature required.', margin, footerY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generated via ${PLATFORM_BRANDING.fullTitle}`, pageWidth - margin, footerY, { align: 'right' });
}

export function downloadSinglePayslipPdf(row: ParsedPayrollRow, branding: CompanyBranding): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  drawPayslipOnPage(doc, row, branding);
  const safeName = row.result.memberName.replace(/\s+/g, '_');
  doc.save(`Payslip_${safeName}_${row.rawInput.wageYear}_${String(row.rawInput.wageMonth).padStart(2, '0')}.pdf`);
}

export function downloadBatchPayslipsPdf(
  rows: ParsedPayrollRow[],
  branding: CompanyBranding,
  wageMonth: number,
  wageYear: number
): void {
  if (rows.length === 0) return;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  rows.forEach((row, index) => {
    if (index > 0) doc.addPage();
    drawPayslipOnPage(doc, row, branding);
  });
  const safeCompany = branding.companyName.replace(/[^A-Za-z0-9]/g, '_');
  doc.save(`Payslips_${safeCompany}_${wageYear}_${String(wageMonth).padStart(2, '0')}.pdf`);
}