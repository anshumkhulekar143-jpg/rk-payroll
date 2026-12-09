import jsPDF from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import { PLATFORM_BRANDING } from '../../config/brandConfig';

export interface EmployeeMasterRecord {
  id?: string;
  company_id: string;
  emp_code: string;
  full_name: string;
  father_or_spouse_name?: string;
  gender: 'M' | 'F' | 'O';
  dob?: string;
  doj?: string;
  nature_of_work: string;
  branch_location: 'SAMBHAJI_NAGAR' | 'PANT_NAGAR';
  aadhaar_number?: string;
  aadhaar_verified: boolean;
  pan_number?: string;
  uan?: string;
  uan_verified: boolean;
  esic_ip_number?: string;
  esic_verified: boolean;
  bank_account_number?: string;
  ifsc_code?: string;
  bank_name?: string;
  bank_branch?: string;
  bank_verified: boolean;
  rate_basic_per_day: number;
  rate_hra_per_day: number;
  rate_conv_per_day: number;
  status: 'ACTIVE' | 'INACTIVE';
}

const D_TABLE = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const P_TABLE = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function validateAadhaarChecksum(aadhaarRaw: string): { valid: boolean; message: string } {
  const digits = (aadhaarRaw || '').replace(/\D/g, '');
  if (digits.length !== 12) {
    return { valid: false, message: 'Aadhaar must be exactly 12 digits.' };
  }
  if (/^[01]/.test(digits)) {
    return { valid: false, message: 'Aadhaar cannot start with 0 or 1.' };
  }
  let c = 0;
  const reversed = digits.split('').reverse().map(Number);
  for (let i = 0; i < reversed.length; i++) {
    c = D_TABLE[c][P_TABLE[i % 8][reversed[i]]];
  }
  return c === 0
    ? { valid: true, message: 'Valid UIDAI Verhoeff Checksum' }
    : { valid: false, message: 'Invalid Aadhaar checksum digit.' };
}

export async function verifyBankIfscLive(ifscRaw: string): Promise<{
  valid: boolean;
  bankName: string;
  branchName: string;
  city: string;
  error?: string;
}> {
  const ifsc = (ifscRaw || '').trim().toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    return { valid: false, bankName: '', branchName: '', city: '', error: 'Invalid 11-character IFSC format.' };
  }
  try {
    const res = await fetch(`https://ifsc.razorpay.com/${ifsc}`);
    if (!res.ok) {
      return { valid: false, bankName: '', branchName: '', city: '', error: 'IFSC code not found in RBI directory.' };
    }
    const data = await res.json();
    return {
      valid: true,
      bankName: data.BANK || '',
      branchName: data.BRANCH || '',
      city: data.CITY || '',
    };
  } catch {
    return { valid: false, bankName: '', branchName: '', city: '', error: 'Network error verifying IFSC.' };
  }
}

export function downloadOfferLetterPdf(
  emp: EmployeeMasterRecord,
  companyName: string,
  establishmentAddress: string,
  siteName: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(companyName.toUpperCase(), margin, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(establishmentAddress.toUpperCase(), margin, 20);
  doc.text(`Deputation Site: ${siteName.toUpperCase()}`, margin, 25.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('OFFER CUM APPOINTMENT LETTER', pageWidth / 2, 43, { align: 'center' });
  doc.setLineWidth(0.4);
  doc.line(70, 45, pageWidth - 70, 45);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  const todayStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  doc.text(`Ref No: OME/HR/${new Date().getFullYear()}/${emp.emp_code}`, margin, 54);
  doc.text(`Date: ${todayStr}`, pageWidth - margin, 54, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.text(`To,`, margin, 64);
  doc.text(`${emp.full_name.toUpperCase()}`, margin, 69.5);
  doc.setFont('helvetica', 'normal');
  if (emp.father_or_spouse_name) {
    doc.text(`S/o / D/o / W/o: ${emp.father_or_spouse_name.toUpperCase()}`, margin, 75);
  }
  doc.text(`Employee Code: ${emp.emp_code}   |   UAN: ${emp.uan || 'To be allotted'}`, margin, 80.5);

  const bodyIntro = [
    `Dear ${emp.full_name.toUpperCase()},`,
    '',
    `With reference to your application and subsequent interview, we are pleased to appoint you in ${companyName.toUpperCase()} as "${emp.nature_of_work}" (Deputed at ${siteName.toUpperCase()}) with effect from ${emp.doj || todayStr}.`,
    '',
    `Your compensation structure based on 26 working days per month is detailed below:`,
  ];
  doc.text(bodyIntro, margin, 90, { maxWidth: pageWidth - margin * 2, lineHeightFactor: 1.45 });

  const monthlyBasic = Math.round(emp.rate_basic_per_day * 26);
  const monthlyHra = Math.round(emp.rate_hra_per_day * 26);
  const monthlyConv = Math.round(emp.rate_conv_per_day * 26);
  const monthlyGross = monthlyBasic + monthlyHra + monthlyConv;
  const empPf = Math.round(Math.min(monthlyBasic, 25000) * 0.12);
  const empEsic = monthlyGross <= 21000 ? Math.ceil(monthlyBasic * 0.0075) : 0;
  const emprPf = Math.round(Math.min(monthlyBasic, 25000) * 0.13);
  const emprEsic = monthlyGross <= 21000 ? Math.ceil(monthlyBasic * 0.0325) : 0;
  const netTakeHome = monthlyGross - empPf - empEsic - 200;
  const totalCtc = monthlyGross + emprPf + emprEsic;

  const offerBody: RowInput[] = [
    ['Basic + Dearness Allowance (DA)', emp.rate_basic_per_day.toFixed(2), monthlyBasic.toLocaleString('en-IN'), (monthlyBasic * 12).toLocaleString('en-IN')],
    ['House Rent Allowance (HRA)', emp.rate_hra_per_day.toFixed(2), monthlyHra.toLocaleString('en-IN'), (monthlyHra * 12).toLocaleString('en-IN')],
    ['Conveyance / Other Allowance', emp.rate_conv_per_day.toFixed(2), monthlyConv.toLocaleString('en-IN'), (monthlyConv * 12).toLocaleString('en-IN')],
    [
      { content: 'GROSS EARNINGS (A)', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
      '',
      { content: `Rs. ${monthlyGross.toLocaleString('en-IN')}`, styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
      { content: `Rs. ${(monthlyGross * 12).toLocaleString('en-IN')}`, styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
    ],
    ['Less: Employee EPF (12%)', '—', empPf.toLocaleString('en-IN'), (empPf * 12).toLocaleString('en-IN')],
    ['Less: Employee ESIC (0.75%)', '—', empEsic.toLocaleString('en-IN'), (empEsic * 12).toLocaleString('en-IN')],
    ['Less: Professional Tax (MH PT)', '—', '200', '2,500'],
    [
      { content: 'ESTIMATED NET TAKE-HOME', styles: { fontStyle: 'bold' } },
      '',
      { content: `Rs. ${netTakeHome.toLocaleString('en-IN')}`, styles: { fontStyle: 'bold' } },
      { content: `Rs. ${(netTakeHome * 12 - 100).toLocaleString('en-IN')}`, styles: { fontStyle: 'bold' } },
    ],
    ['Add: Employer PF (13%) + ESIC (3.25%)', '—', (emprPf + emprEsic).toLocaleString('en-IN'), ((emprPf + emprEsic) * 12).toLocaleString('en-IN')],
    [
      { content: 'TOTAL COST TO COMPANY (CTC)', styles: { fontStyle: 'bold', fillColor: [226, 232, 240] } },
      '',
      { content: `Rs. ${totalCtc.toLocaleString('en-IN')}`, styles: { fontStyle: 'bold', fillColor: [226, 232, 240] } },
      { content: `Rs. ${(totalCtc * 12).toLocaleString('en-IN')}`, styles: { fontStyle: 'bold', fillColor: [226, 232, 240] } },
    ],
  ];

  autoTable(doc, {
    startY: 124,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 3 },
    head: [['SALARY COMPONENT', 'PER DAY RATE (Rs.)', 'MONTHLY (26 DAYS)', 'ANNUAL CTC (Rs.)']],
    body: offerBody,
  });

  const termsY = 224;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    [
      'Terms & Conditions:',
      '1. You shall abide by all safety, discipline, and statutory rules applicable at the client premises.',
      '2. Statutory deductions (EPF, ESIC, PT, LWF) are governed by prevailing Maharashtra/Central Labour Laws.',
      '3. Please sign and return the duplicate copy of this letter along with Aadhaar, PAN, and Bank Passbook.',
    ],
    margin,
    termsY,
    { maxWidth: pageWidth - margin * 2, lineHeightFactor: 1.4 }
  );

  doc.setFont('helvetica', 'bold');
  doc.text(`For ${companyName.toUpperCase()}`, margin, 265);
  doc.text('Authorised Signatory', margin, 278);
  doc.text('Accepted & Signed by Employee', pageWidth - margin, 278, { align: 'right' });

  doc.save(`Offer_Letter_${emp.emp_code}_${emp.full_name.replace(/\s+/g, '_')}.pdf`);
}

export interface ClientInvoiceInput {
  invoiceNumber: string;
  invoiceDate: string;
  billingMonthLabel: string;
  clientName: string;
  clientAddress: string;
  clientGstin?: string;
  employeeCount: number;
  ratePerEmployee: number;
  fixedConsultancyFee: number;
  gstRatePercent: number;
  isInterstateIgst: boolean;
  consultantName?: string;
  consultantGstin?: string;
  consultantUpiOrBank?: string;
}

export function downloadClientGstInvoicePdf(inv: ClientInvoiceInput): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;

  const issuer = (inv.consultantName || 'R K & SONS').toUpperCase();
  const manpowerFee = inv.employeeCount * inv.ratePerEmployee;
  const taxableValue = manpowerFee + inv.fixedConsultancyFee;
  const totalGst = Math.round((taxableValue * inv.gstRatePercent) / 100);
  const cgst = inv.isInterstateIgst ? 0 : Math.round(totalGst / 2);
  const sgst = inv.isInterstateIgst ? 0 : totalGst - cgst;
  const igst = inv.isInterstateIgst ? totalGst : 0;
  const grandTotal = taxableValue + totalGst;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(issuer, margin, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text('EPF, ESIC, PT, LWF Statutory Compliance & Payroll Consultants • Chhatrapati Sambhajinagar (MH)', margin, 20.5);
  if (inv.consultantGstin) {
    doc.text(`GSTIN: ${inv.consultantGstin.toUpperCase()}   |   SAC Code: 998513`, margin, 26);
  }
  doc.setTextColor(34, 211, 238);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('TAX INVOICE', pageWidth - margin, 15, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(`Invoice No: ${inv.invoiceNumber}`, pageWidth - margin, 44, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Invoice Date: ${inv.invoiceDate}`, pageWidth - margin, 49.5, { align: 'right' });
  doc.text(`Billing Period: ${inv.billingMonthLabel}`, pageWidth - margin, 55, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.text('BILLED TO:', margin, 44);
  doc.text(inv.clientName.toUpperCase(), margin, 49.5);
  doc.setFont('helvetica', 'normal');
  doc.text(inv.clientAddress, margin, 55, { maxWidth: 105 });
  if (inv.clientGstin) {
    doc.text(`Client GSTIN: ${inv.clientGstin.toUpperCase()}`, margin, 67);
  }

  const invoiceBody: RowInput[] = [
    [
      '1',
      `Monthly EPF ECR, ESIC Challan, PT, LWF & Wage Register Processing (${inv.billingMonthLabel})`,
      '998513',
      String(inv.employeeCount),
      inv.ratePerEmployee.toFixed(2),
      manpowerFee.toLocaleString('en-IN'),
    ],
  ];

  if (inv.fixedConsultancyFee > 0) {
    invoiceBody.push([
      '2',
      'Monthly Statutory Retainership & Audit Advisory Fee',
      '998513',
      '1',
      inv.fixedConsultancyFee.toFixed(2),
      inv.fixedConsultancyFee.toLocaleString('en-IN'),
    ]);
  }

  invoiceBody.push([
    { content: 'Taxable Value', colSpan: 5, styles: { halign: 'right' as const, fontStyle: 'bold' } },
    { content: `Rs. ${taxableValue.toLocaleString('en-IN')}`, styles: { fontStyle: 'bold' } },
  ]);

  if (inv.isInterstateIgst) {
    invoiceBody.push([
      { content: `Add: IGST @ ${inv.gstRatePercent}%`, colSpan: 5, styles: { halign: 'right' as const } },
      `Rs. ${igst.toLocaleString('en-IN')}`,
    ]);
  } else {
    invoiceBody.push(
      [
        { content: `Add: CGST @ ${inv.gstRatePercent / 2}%`, colSpan: 5, styles: { halign: 'right' as const } },
        `Rs. ${cgst.toLocaleString('en-IN')}`,
      ],
      [
        { content: `Add: SGST @ ${inv.gstRatePercent / 2}%`, colSpan: 5, styles: { halign: 'right' as const } },
        `Rs. ${sgst.toLocaleString('en-IN')}`,
      ]
    );
  }

  invoiceBody.push([
    {
      content: 'GRAND TOTAL PAYABLE',
      colSpan: 5,
      styles: { halign: 'right' as const, fontStyle: 'bold', fillColor: [226, 232, 240] },
    },
    {
      content: `Rs. ${grandTotal.toLocaleString('en-IN')}`,
      styles: { fontStyle: 'bold', fillColor: [226, 232, 240] },
    },
  ]);

  autoTable(doc, {
    startY: 75,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 3.5 },
    head: [['SR.', 'DESCRIPTION OF COMPLIANCE & PAYROLL SERVICES', 'SAC', 'QTY', 'RATE (Rs.)', 'AMOUNT (Rs.)']],
    body: invoiceBody,
  });

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Payment / Bank Details:', margin, 175);
  doc.setFont('helvetica', 'normal');
  doc.text(inv.consultantUpiOrBank || 'A/c Name: R K & SONS   |   UPI / NEFT: 8669421645@upi', margin, 181);

  doc.setFont('helvetica', 'bold');
  doc.text(`For ${issuer}`, pageWidth - margin, 210, { align: 'right' });
  doc.text('Authorised Signatory (ANSHUM KHULEKAR)', pageWidth - margin, 226, { align: 'right' });

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated via ${PLATFORM_BRANDING.fullTitle}`, margin, 282);

  doc.save(`${issuer.replace(/\s+/g, '_')}_Invoice_${inv.invoiceNumber}.pdf`);
}