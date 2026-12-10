import { RecordReportData } from './ReportData';

/**
 * REQ 14 (C15, SOLID — S, O e D):
 * Contrato para geração do relatório PDF de uma evidência probatória.
 */
export interface IPdfReportGenerator {
  generate(data: RecordReportData): Promise<Buffer>;
}
