import * as XLSX from 'xlsx';
import { ParsedPayrollRow } from './excelPayrollParser';
import { StatutoryBreakdown } from './statutoryEngine';

type BreakdownExtra = StatutoryBreakdown & {
  grossWagesForEsic?: number;
  esicWages?: number;
  grossWages?: number;
};

const getEsicGrossWages = (result: StatutoryBreakdown, grossFallback = 0): number => {
  const extra = result as BreakdownExtra;
  return extra.grossWagesForEsic ?? extra.esicWages ?? extra.grossWages ?? grossFallback;
};

export interface EsicContributionSummary {
  ipNumber: string;
  ipName: string;
  empCode: string;
  paidDays: number;
  wages: number;
  ipContribution: number;
  employerContribution: number;
  totalContribution: number;
  reasonCode: string;
}

export function buildEsicContributionRows(rows: ParsedPayrollRow[]): EsicContributionSummary[] {
  return rows
    .filter(({ rawInput, result }) => {
      const ipNo = (result.esicIpNumber || rawInput.esicIpNumber || '').trim();
      return Boolean(ipNo) || result.empEsic > 0 || result.emprEsic > 0;
    })
    .map(({ rawInput, result }) => {
      const ipNumber = (result.esicIpNumber || rawInput.esicIpNumber || '').trim();
      const wages =
        result.empEsic > 0
          ? Math.round(getEsicGrossWages(result, result.totalEarnings ?? 0))
          : 0;
      const ipContribution = Math.round(result.empEsic ?? 0);
      const employerContribution = Math.round(result.emprEsic ?? 0);
      const totalContribution = ipContribution + employerContribution;

      return {
        ipNumber,
        ipName: result.memberName,
        empCode: rawInput.employeeId || '',
        paidDays: Number((rawInput.paidDays ?? 0).toFixed(2)),
        wages,
        ipContribution,
        employerContribution,
        totalContribution,
        reasonCode: wages === 0 ? '0' : '',
      };
    });
}

export function generateEsicContributionCsv(rows: ParsedPayrollRow[]): string {
  const items = buildEsicContributionRows(rows);
  const headers = [
    'IP Number',
    'IP Name',
    'No of Days for which wages paid/payable during the month',
    'Total Monthly Wages',
    'IP Contribution',
    'Employer Contribution',
    'Reason Code for zero workings day(s)',
    'Last Working Day',
  ];

  const lines = [headers.join(',')];
  for (const item of items) {
    const safeName = `"${(item.ipName || '').replace(/"/g, '""')}"`;
    lines.push(
      [
        item.ipNumber,
        safeName,
        item.paidDays,
        item.wages,
        item.ipContribution,
        item.employerContribution,
        item.reasonCode,
        '',
      ].join(',')
    );
  }
  return lines.join('\n');
}

export function downloadEsicStatementExcel(
  rows: ParsedPayrollRow[],
  companyName: string,
  wageMonth: number,
  wageYear: number
): void {
  const esicRows = buildEsicContributionRows(rows).map((item, idx) => ({
    'SR. NO.': idx + 1,
    'IP NUMBER': item.ipNumber,
    'IP NAME': item.ipName,
    'EMP CODE': item.empCode,
    'NO OF DAYS': item.paidDays,
    'TOTAL MONTHLY WAGES': item.wages,
    'IP CONTRIBUTION (0.75%)': item.ipContribution,
    'EMPLOYER CONTRIBUTION (3.25%)': item.employerContribution,
    'TOTAL CONTRIBUTION (4.00%)': item.totalContribution,
    'REASON CODE': item.reasonCode,
    'LAST WORKING DAY': '',
  }));

  const ws = XLSX.utils.json_to_sheet(esicRows);
  const wb = XLSX.utils.book_new();
  const safeName = (companyName || 'Payroll').replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.utils.book_append_sheet(wb, ws, 'ESIC_Statement');
  XLSX.writeFile(wb, `ESIC_Statement_${safeName}_${wageYear}_${wageMonth}.xlsx`);
}

export function downloadPtStatementExcel(
  rows: ParsedPayrollRow[],
  companyName: string,
  wageMonth: number,
  wageYear: number
): void {
  const ptRows = rows
    .filter(({ result }) => (result.pt ?? 0) > 0)
    .map(({ rawInput, result }, idx) => ({
      'SR. NO.': idx + 1,
      'EMP CODE': rawInput.employeeId || '',
      'EMPLOYEE NAME': result.memberName,
      'UAN NO.': result.uan || '',
      'GROSS WAGES': Math.round(result.totalEarnings ?? 0),
      'PT DEDUCTED': Math.round(result.pt ?? 0),
      DEPARTMENT: result.deptCode ?? 1,
      BRANCH: result.branchLocation || 'SAMBHAJI_NAGAR',
    }));

  const ws = XLSX.utils.json_to_sheet(ptRows);
  const wb = XLSX.utils.book_new();
  const safeName = (companyName || 'Payroll').replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.utils.book_append_sheet(wb, ws, 'PT_Statement');
  XLSX.writeFile(wb, `PT_Statement_${safeName}_${wageYear}_${wageMonth}.xlsx`);
}