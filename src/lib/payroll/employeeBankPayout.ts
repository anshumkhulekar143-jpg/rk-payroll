import * as XLSX from 'xlsx';
import { ParsedPayrollRow } from './excelPayrollParser';

export interface EmployeePayoutItem {
  srNo: number;
  empCode: string;
  employeeName: string;
  uan: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  netPayable: number;
  hasBankDetails: boolean;
}

export function buildEmployeePayoutList(rows: ParsedPayrollRow[]): EmployeePayoutItem[] {
  return rows.map(({ rawInput, result }, index) => {
    const accountNumber = String(rawInput.bankAccountNumber ?? '').trim();
    const ifscCode = String(rawInput.ifscCode ?? '').trim().toUpperCase();
    const bankName = String(rawInput.bankName ?? '').trim();

    return {
      srNo: index + 1,
      empCode: rawInput.employeeId || `EMP-${index + 1}`,
      employeeName: result.memberName,
      uan: result.uan || '',
      bankName,
      accountNumber,
      ifscCode,
      netPayable: Math.round(result.netPayable),
      hasBankDetails: Boolean(accountNumber && ifscCode),
    };
  });
}

export function downloadEmployeeAccountPayoutExcel(
  rows: ParsedPayrollRow[],
  companyName: string,
  wageMonth: number,
  wageYear: number
): { totalEmployees: number; missingBankCount: number; totalAmount: number } {
  const items = buildEmployeePayoutList(rows);

  const exportData = items.map((item) => ({
    'SR. NO.': item.srNo,
    'EMP CODE': item.empCode,
    'BENEFICIARY NAME': item.employeeName,
    'BANK NAME': item.bankName || 'N/A',
    'ACCOUNT NUMBER': item.accountNumber || 'MISSING',
    'IFSC CODE': item.ifscCode || 'MISSING',
    'TRANSFER AMOUNT (INR)': item.netPayable,
    'TRANSFER MODE': 'NEFT / IMPS',
    'REMARKS': `${companyName} Salary ${wageMonth}/${wageYear}`,
    'KYC STATUS': item.hasBankDetails ? 'READY' : 'CHECK ACCOUNT/IFSC',
  }));

  const ws = XLSX.utils.json_to_sheet(exportData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Employee_Account_Payouts');
  XLSX.writeFile(wb, `Employee_Account_Payouts_${wageYear}_${wageMonth}.xlsx`);

  return {
    totalEmployees: items.length,
    missingBankCount: items.filter((i) => !i.hasBankDetails).length,
    totalAmount: items.reduce((sum, i) => sum + i.netPayable, 0),
  };
}