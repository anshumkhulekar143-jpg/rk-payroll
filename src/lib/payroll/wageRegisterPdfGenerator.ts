import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ParsedPayrollRow } from './excelPayrollParser';
import { CompanyBranding } from './payslipPdfGenerator';
import { PLATFORM_BRANDING } from '../../config/brandConfig';

const SHORT_MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

function fmtInt(val: number): string {
  return Math.round(val || 0).toString();
}

function fmtDec(val: number): string {
  return Number(val || 0).toFixed(2);
}

export interface WageRegisterOptions {
  siteName?: string;
  paymentDate?: string;
  unitFilter: 'ALL' | 'SAMBHAJI_NAGAR' | 'PANT_NAGAR';
}

export function downloadWageRegisterPdf(
  rows: ParsedPayrollRow[],
  branding: CompanyBranding,
  wageMonth: number,
  wageYear: number,
  options: WageRegisterOptions
): void {
  if (rows.length === 0) return;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 10;

  const isUk = options.unitFilter === 'PANT_NAGAR';
  const branchInfo = isUk
    ? branding.branches.PANT_NAGAR
    : branding.branches.SAMBHAJI_NAGAR;

  const monthTitle = `${SHORT_MONTHS[wageMonth - 1] ?? wageMonth} - ${wageYear}`;
  const nextMonth = wageMonth === 12 ? 1 : wageMonth + 1;
  const nextYear = wageMonth === 12 ? wageYear + 1 : wageYear;
  const defaultFoxPayDate = `7TH ${SHORT_MONTHS[nextMonth - 1]} ${nextYear}`;

  const siteLabel = (options.siteName || 'ENDURANCE TECH LTD. K-120').toUpperCase();
  const estName = branding.companyName.toUpperCase();
  const estAddr = (
    branchInfo.addressLine || 'PLOT NO. K-208, M.I.D.C., WALUJ, AURANGABAD.'
  ).toUpperCase();
  const esiCode = branchInfo.esicEmployerCode || '25000019530001001';
  const pfCode = branchInfo.pfEstablishmentCode || 'MH/AB/01575';
  const payDateLabel = (options.paymentDate || defaultFoxPayDate).toUpperCase();

  const drawRegisterHeader = (pageNo: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);

    doc.text(`Name & Address : ${estName}`, margin, 10);
    doc.setFont('helvetica', 'normal');
    doc.text(`of the Estab.  : ${estAddr}`, margin, 14.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Site Name      : ${siteLabel}`, margin, 19.5);

    doc.text(`E.S.I. Code No : ${esiCode}`, 155, 10);
    doc.text(`P.F. Code No.  : ${pfCode}`, 155, 14.5);

    doc.text(`page no. ${pageNo}`, pageWidth - margin, 10, { align: 'right' });
    doc.setFontSize(9.5);
    doc.text(`SALARY SHEET FOR THE MONTH OF ${monthTitle}`, pageWidth - margin, 19.5, {
      align: 'right',
    });

    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.35);
    doc.line(margin, 22.5, pageWidth - margin, 22.5);
    doc.line(margin, 23.7, pageWidth - margin, 23.7);
  };

  // FoxPro REC_COUNTER >= 15 (15 employees per page)
  const ROWS_PER_PAGE = 15;
  const chunks: ParsedPayrollRow[][] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) {
    chunks.push(rows.slice(i, i + ROWS_PER_PAGE));
  }

  const cum = {
    days: 0,
    otHours: 0,
    payBasic: 0,
    payHra: 0,
    payEdu: 0,
    payConv: 0,
    payWash: 0,
    rabMisc: 0,
    otAmt: 0,
    arrears: 0,
    gross: 0,
    adv: 0,
    lwf: 0,
    esic: 0,
    pf: 0,
    pt: 0,
    totalDed: 0,
    netPay: 0,
  };

  chunks.forEach((pageRows, pageIdx) => {
    if (pageIdx > 0) doc.addPage();
    const pageNumber = pageIdx + 1;
    const isLastPage = pageIdx === chunks.length - 1;
    drawRegisterHeader(pageNumber);

    const bodyRows = pageRows.map(({ rawInput, result }, localIdx) => {
      const globalSr = pageIdx * ROWS_PER_PAGE + localIdx + 1;

      const rBsda = rawInput.rateBasicPerDay ?? 599.42;
      const rHra = rawInput.rateHraPerDay ?? 29.43;
      const rEdu = rawInput.rateEducationPerDay ?? 0;
      const rConv = rawInput.rateConveyancePerDay ?? 11.78;
      const rWash = rawInput.rateWashingPerDay ?? 0;

      const payBasic = Math.round(rawInput.earnedBasic + rawInput.earnedDa);
      const payHra = Math.round(rawInput.earnedHra);
      const payEdu = Math.round(rawInput.earnedEducation ?? 0);
      const payConv = Math.round(rawInput.earnedSpecialAllowance);
      const payWash = Math.round(rawInput.earnedWashing ?? 0);
      const rabMisc = Math.round(rawInput.rabMiscAmount ?? 0);
      const otHours = rawInput.printedOtHours ?? rawInput.otHours ?? 0;
      const otAmt = Math.round(rawInput.overtimeWages);
      const arrears = Math.round(rawInput.arrearsWages ?? 0);
      const gross = Math.round(result.totalEarnings);

      const adv = Math.round(result.otherDeductions + result.tds);
      const lwf = Math.round(result.empLwf);
      const esic = Math.round(result.empEsic);
      const pf = Math.round(result.empPf);
      const pt = Math.round(result.pt);
      const totalDed = Math.round(result.totalDeductions);
      const netPay = Math.round(result.netPayable);

      cum.days += rawInput.paidDays;
      cum.otHours += otHours;
      cum.payBasic += payBasic;
      cum.payHra += payHra;
      cum.payEdu += payEdu;
      cum.payConv += payConv;
      cum.payWash += payWash;
      cum.rabMisc += rabMisc;
      cum.otAmt += otAmt;
      cum.arrears += arrears;
      cum.gross += gross;
      cum.adv += adv;
      cum.lwf += lwf;
      cum.esic += esic;
      cum.pf += pf;
      cum.pt += pt;
      cum.totalDed += totalDed;
      cum.netPay += netPay;

      const pfDisplay = result.pfMemberNumber
        ? result.pfMemberNumber.includes('/')
          ? result.pfMemberNumber
          : `${pfCode}/${result.pfMemberNumber}`
        : '';
      const idLine = `${result.esicIpNumber || '0'}   ${result.uan || ''}   ${pfDisplay}`;

      return [
        String(globalSr),
        `${result.memberName}\n${idLine}`,
        result.natureOfWork || 'UNSKILLED',
        fmtDec(rawInput.paidDays),
        fmtDec(otHours),
        `${fmtDec(rBsda)}\n${fmtDec(rHra)}\n${fmtDec(rEdu)}`,
        `${fmtDec(rConv)}\n${fmtDec(rWash)}`,
        `${fmtInt(payBasic)}\n${fmtInt(payHra)}\n${fmtInt(payEdu)}`,
        `${fmtInt(payConv)}\n${fmtInt(payWash)}\n${fmtInt(rabMisc)}`,
        `${fmtInt(otAmt)}\n${fmtInt(arrears)}`,
        fmtInt(gross),
        fmtInt(adv),
        fmtInt(lwf),
        fmtInt(esic),
        fmtInt(pf),
        fmtInt(pt),
        fmtInt(totalDed),
        fmtInt(netPay),
        payDateLabel,
        '',
      ];
    });

    // FoxPro bottom row: "TOTAL UPTO PAGE X" on intermediate pages, "GRAND TOTAL >>------>" on last page
    bodyRows.push([
      '',
      isLastPage
        ? `GRAND TOTAL >>------>  (${rows.length} EMP)`
        : `TOTAL UPTO PAGE ${pageNumber}   (CONT. ON PAGE ${pageNumber + 1})`,
      '',
      fmtDec(cum.days),
      fmtDec(cum.otHours),
      '',
      '',
      `${fmtInt(cum.payBasic)}\n${fmtInt(cum.payHra)}\n${fmtInt(cum.payEdu)}`,
      `${fmtInt(cum.payConv)}\n${fmtInt(cum.payWash)}\n${fmtInt(cum.rabMisc)}`,
      `${fmtInt(cum.otAmt)}\n${fmtInt(cum.arrears)}`,
      fmtInt(cum.gross),
      fmtInt(cum.adv),
      fmtInt(cum.lwf),
      fmtInt(cum.esic),
      fmtInt(cum.pf),
      fmtInt(cum.pt),
      fmtInt(cum.totalDed),
      fmtInt(cum.netPay),
      '',
      '',
    ]);

    autoTable(doc, {
      startY: 26,
      margin: { top: 26, left: margin, right: margin, bottom: 10 },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.2,
        cellPadding: 1.5,
        lineColor: [100, 116, 139],
        lineWidth: 0.18,
        textColor: [15, 23, 42],
        valign: 'middle',
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        fontSize: 6.7,
        halign: 'center',
      },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center' },
        1: { cellWidth: 54, halign: 'left' },
        2: { cellWidth: 19, halign: 'center' },
        3: { cellWidth: 14, halign: 'right' },
        4: { cellWidth: 13, halign: 'right' },
        5: { cellWidth: 17, halign: 'right' },
        6: { cellWidth: 15, halign: 'right' },
        7: { cellWidth: 18, halign: 'right' },
        8: { cellWidth: 16, halign: 'right' },
        9: { cellWidth: 17, halign: 'right' },
        10: { cellWidth: 19, halign: 'right', fontStyle: 'bold' },
        11: { cellWidth: 14, halign: 'right' },
        12: { cellWidth: 10, halign: 'right' },
        13: { cellWidth: 12, halign: 'right' },
        14: { cellWidth: 14, halign: 'right' },
        15: { cellWidth: 12, halign: 'right' },
        16: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
        17: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
        18: { cellWidth: 22, halign: 'center' },
        19: { cellWidth: 38, halign: 'center' },
      },
      head: [
        [
          { content: 'SR.\nNO.', rowSpan: 2 },
          { content: 'NAME OF EMPLOYEE\n------------------------------------------------\nPF NO. OF EMPLOYEE', rowSpan: 2 },
          { content: 'NATURE\nOF WORK', rowSpan: 2 },
          { content: 'TOTAL\nDAYS\nPAYABLE', rowSpan: 2 },
          { content: 'OVER\nTIME\nHOURS', rowSpan: 2 },
          { content: 'RATE OF PAY', colSpan: 2 },
          { content: 'PAYABLE', colSpan: 2 },
          { content: 'MISC', rowSpan: 1 },
          { content: 'GROSS\nWAGES', rowSpan: 2 },
          { content: 'DEDUCTIONS', colSpan: 5 },
          { content: 'TOTAL\nDEDUC-\nTION', rowSpan: 2 },
          { content: 'NET\nWAGES\nPAYABLE', rowSpan: 2 },
          { content: 'DATE OF\nPAYMENT', rowSpan: 2 },
          { content: 'SIGNATURE', rowSpan: 2 },
        ],
        [
          'BS.+ DA.\nH.R.A.\nEDUCATION',
          'CONVEY.\nWASHING',
          'B.S.+D.A.\nH.R.A.\nEDUCATION',
          'CONVEY.\nWASHING\nR.A.B.',
          'OVER TIME\nAMOUNT\nARREARS',
          'ADVANCE',
          'LWF',
          'E.S.I.',
          'PF',
          'PT',
        ],
      ],
      body: bodyRows,
      didParseCell: (hook) => {
        if (hook.section === 'body' && hook.row.index === bodyRows.length - 1) {
          hook.cell.styles.fontStyle = 'bold';
          hook.cell.styles.fillColor = [226, 232, 240];
        } else if (hook.section === 'body') {
          hook.cell.styles.minCellHeight = 13.5;
        }
      },
    });
  });

  doc.save(`OM_MAHABALI_Salary_Sheet_${options.unitFilter}_${SHORT_MONTHS[wageMonth - 1]}_${wageYear}.pdf`);
}

/**
 * Exact FoxPro INFORM.REP — "INFORMATION OF SALARY SHEET FOR THE MONTH <NEXT_MONTH>"
 */
export function downloadNextMonthInfoSheetPdf(
  rows: ParsedPayrollRow[],
  branding: CompanyBranding,
  wageMonth: number,
  wageYear: number,
  unitFilter: 'ALL' | 'SAMBHAJI_NAGAR' | 'PANT_NAGAR'
): void {
  if (rows.length === 0) return;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;

  const isUk = unitFilter === 'PANT_NAGAR';
  const branchInfo = isUk ? branding.branches.PANT_NAGAR : branding.branches.SAMBHAJI_NAGAR;

  const nextMonth = wageMonth === 12 ? 1 : wageMonth + 1;
  const nextYear = wageMonth === 12 ? wageYear + 1 : wageYear;
  const nextMonthTitle = `${SHORT_MONTHS[nextMonth - 1]} - ${nextYear}`;

  const esiCode = branchInfo.esicEmployerCode || '25000019530001001';
  const pfCode = branchInfo.pfEstablishmentCode || 'MH/AB/01575';

  const body = rows.map(({ rawInput, result }, idx) => [
    String(idx + 1),
    `${result.memberName}\nESI: ${result.esicIpNumber || '0'}   PF: ${result.pfMemberNumber || '0'}   AGE: ${rawInput.age}   SEX: ${rawInput.gender}`,
    `${result.natureOfWork || 'UNSKILLED'}\nDOJ: ${rawInput.dateOfJoining || '—'}`,
    '',
    `${fmtDec(rawInput.rateBasicPerDay ?? 599.42)}\n5.00`,
    rawInput.lastWorkingDay || '',
  ]);

  autoTable(doc, {
    startY: 36,
    margin: { top: 36, left: margin, right: margin, bottom: 12 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.2,
      lineColor: [100, 116, 139],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      1: { cellWidth: 78, halign: 'left' },
      2: { cellWidth: 32, halign: 'center' },
      3: { cellWidth: 18, halign: 'center' },
      4: { cellWidth: 22, halign: 'right' },
      5: { cellWidth: 24, halign: 'center' },
    },
    head: [
      [
        'SR.\nNO.',
        `NAME OF EMPLOYEE\nESI NO / PF NO / AGE / SEX\n(${esiCode}  ${pfCode})`,
        'NATURE OF WORK\n-----------------\nDATE OF JOINING',
        'TOTAL\nDAYS\nPAYABLE',
        'RATE OF\nPAYMENT',
        'DATE OF\nLEAVING\n---------\nREASON',
      ],
    ],
    body,
    didDrawPage: (data) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(branding.companyName.toUpperCase(), margin + 15, 11);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text((branchInfo.addressLine || 'PLOT NO. K-208, M.I.D.C., WALUJ, AURANGABAD.').toUpperCase(), margin + 15, 16);
      doc.setFont('helvetica', 'bold');
      doc.text(`PAGE NO. ${data.pageNumber}`, pageWidth - margin, 11, { align: 'right' });
      doc.setFontSize(9.5);
      doc.text(`INFORMATION OF SALARY SHEET FOR THE MONTH ${nextMonthTitle}`, pageWidth - margin, 26, {
        align: 'right',
      });
      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text(`INFORM.REP • Generated via ${PLATFORM_BRANDING.fullTitle}`, margin, doc.internal.pageSize.getHeight() - 6);
    },
  });

  doc.save(`OM_MAHABALI_Next_Month_Info_${nextMonthTitle.replace(/\s+/g, '_')}.pdf`);
}