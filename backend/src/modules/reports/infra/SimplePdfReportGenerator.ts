import { IPdfReportGenerator } from '../domain/IPdfReportGenerator';
import { RecordReportData } from '../domain/ReportData';

/**
 * Normaliza caracteres para WinAnsi (Latin-1) seguro em fontes Type1 padrão do PDF 1.4
 * e escapa parênteses/barras invertidas exigidos pela sintaxe de strings PDF.
 */
function escapePdfText(input: string): string {
  const sanitized = input
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\xFF]/g, '?');
  return sanitized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const lines: string[] = [];
  let remaining = text;
  while (remaining.length > maxChars) {
    let breakAt = remaining.lastIndexOf(' ', maxChars);
    if (breakAt <= 0) breakAt = maxChars;
    lines.push(remaining.slice(0, breakAt).trimEnd());
    remaining = remaining.slice(breakAt).trimStart();
  }
  if (remaining) lines.push(remaining);
  return lines;
}

function formatCpf(cpf: string): string {
  const digits = cpf.replace(/\D/g, '');
  if (digits.length !== 11) return cpf;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

/**
 * REQ 14 (C15, SOLID — S e D):
 * Gerador PDF 1.4 puro em TypeScript (sem dependências nativas), contendo todos os
 * campos probatórios do Apêndice A e os hashes SHA-256 verificados (ADR 7).
 */
/** D116: selo do nível no PDF (sem acentos, como o resto do relatório). */
const INTEGRITY_LEVEL_PDF = {
  HIGH: {
    badge: 'NIVEL DE INTEGRIDADE: ALTA',
    label: 'Alta (coleta feita pelo servidor do Veridit)',
    explanation:
      'O Veridit coletou a pagina pelo proprio servidor, com IP, cabecalhos e horario dele. E a prova mais forte.',
  },
  LOW: {
    badge: 'NIVEL DE INTEGRIDADE: BAIXA',
    label: 'Baixa (coleta feita pelo navegador do usuario)',
    explanation:
      'A coleta foi feita pela janela do navegador do usuario: data, endereco e conteudo sao declarados por ele. O Veridit garante a integridade do arquivo recebido.',
  },
} as const;

export class SimplePdfReportGenerator implements IPdfReportGenerator {
  public async generate(data: RecordReportData): Promise<Buffer> {
    const commands: string[] = [];
    let y = 780;

    const addLine = (text: string, size = 10, bold = false, indent = 50) => {
      if (y < 60) return;
      const font = bold ? 'F2' : 'F1';
      commands.push(`BT /${font} ${size} Tf ${indent} ${y} Td (${escapePdfText(text)}) Tj ET`);
      y -= size + 5;
    };

    const addRule = () => {
      if (y < 60) return;
      commands.push(`0.8 w 50 ${y + 6} m 545 ${y + 6} l S`);
      y -= 10;
    };

    const addField = (label: string, value: string) => {
      const wrapped = wrapText(`${label}: ${value}`, 84);
      for (const line of wrapped) {
        addLine(line, 10, false, 50);
      }
    };

    // Cabeçalho Editorial Jurídico (Veridit)
    addLine('VERIDIT — RELATORIO DE PROVA DIGITAL', 16, true);
    addLine('Certificado de Coleta, Cadeia de Custodia e Integridade Criptografica', 10, false);
    addRule();

    // D116: selo do nível de integridade, com uma linha de explicação
    const level = INTEGRITY_LEVEL_PDF[data.integrityLevel] ?? INTEGRITY_LEVEL_PDF.HIGH;
    addLine(level.badge, 12, true);
    for (const line of wrapText(level.explanation, 90)) addLine(line, 9, false);
    addRule();

    // Identificação do Relatório e do Registro (Apêndice A)
    addLine('1. IDENTIFICACAO DO REGISTRO', 12, true);
    addField('ID do Relatorio', data.reportId);
    addField('Gerado em (UTC)', data.generatedAtUtc);
    addField('ID do Registro', data.recordId);
    addField('Titulo', data.title);
    if (data.internalReference) {
      addField('Referencia Interna', data.internalReference);
    }
    y -= 6;

    // Responsável (Apêndice A)
    addLine('2. USUARIO RESPONSAVEL', 12, true);
    addField('Nome', data.responsibleUser.name);
    addField('CPF', formatCpf(data.responsibleUser.cpf));
    if (data.responsibleUser.oab) {
      addField('OAB', data.responsibleUser.oab);
    }
    y -= 6;

    // Coleta e Navegação (Apêndice A)
    addLine('3. DADOS DA COLETA E NAVEGACAO', 12, true);
    addField('Tipo de Captura', data.captureType === 'VIDEO' ? 'Video de navegacao (WebM)' : 'Captura de tela (PNG)');
    const duration =
      data.durationSeconds !== undefined ? `${data.durationSeconds.toFixed(2)} segundos` : 'Nao informada';
    addField('Nivel de Integridade', level.label);
    if (data.collectionMode === 'CLIENT_UPLOAD' && data.captureType === 'SCREENSHOT') {
      // D118: quadro da tela capturado no navegador do usuário; um instante, sem duração
      addField('Modo de Coleta', 'cliente (nao neutro), quadro capturado no navegador do usuario');
      addField('URL Declarada (nao verificada)', data.requestedUrl);
      addField('IP do Envio (cliente)', data.uploadedFromIp || 'Nao informado');
      addField('Momento da Captura (UTC, declarado)', data.startedAtUtc || 'Nao informado');
      addField('Recebimento do Envio (UTC, servidor)', data.uploadedAtUtc || 'Nao informado');
    } else if (data.collectionMode === 'REMOTE_BROWSER') {
      // D117: navegador do Veridit no servidor, controlado pelo usuário; o servidor gravou
      addField('Modo de Coleta', 'navegador remoto do Veridit (gravado pelo servidor)');
      addField('URL Inicial', data.requestedUrl);
      if (data.finalUrl) addField('Ultima URL Navegada', data.finalUrl);
      if (data.httpStatus !== undefined) addField('Codigo HTTP da Primeira Pagina', String(data.httpStatus));
      if (data.visitedUrlCount !== undefined) addField('Enderecos Visitados (lista no manifesto)', String(data.visitedUrlCount));
      addField('IP de Destino da Primeira Pagina', data.serverIp || 'Nao informado');
      addField('Inicio da Gravacao (UTC, servidor)', data.startedAtUtc || 'Nao informado');
      addField('Fim da Gravacao (UTC, servidor)', data.finishedAtUtc || 'Nao informado');
      addField('Duracao da Gravacao', duration);
    } else if (data.collectionMode === 'CLIENT_UPLOAD') {
      // D98: gravado no navegador do usuário; o servidor não testemunhou a coleta. Data, duração e
      // URL são declaradas pelo usuário; IP e instante do recebimento são carimbados pelo servidor.
      addField('Modo de Coleta', 'cliente (nao neutro), gravado no navegador do usuario');
      addField('URL Declarada (nao verificada)', data.requestedUrl);
      addField('IP do Envio (cliente)', data.uploadedFromIp || 'Nao informado');
      addField('Inicio da Gravacao (UTC, declarado)', data.startedAtUtc || 'Nao informado');
      addField('Fim da Gravacao (UTC, declarado)', data.finishedAtUtc || 'Nao informado');
      addField('Duracao da Gravacao (declarada)', duration);
      addField('Recebimento do Envio (UTC, servidor)', data.uploadedAtUtc || 'Nao informado');
    } else {
      addField('URL Solicitada', data.requestedUrl);
      if (data.finalUrl) {
        addField('URL Final Navegada', data.finalUrl);
      }
      if (data.httpStatus !== undefined) {
        addField('Codigo HTTP', String(data.httpStatus));
      }
      addField('IP do Servidor de Coleta', data.serverIp || 'Nao informado');
      addField('Inicio da Coleta (UTC)', data.startedAtUtc || 'Nao informado');
      addField('Fim da Coleta (UTC)', data.finishedAtUtc || 'Nao informado');
      addField('Duracao', duration);
    }
    addField('Arquivos Capturados', `${data.imageCount} imagem(ns), ${data.videoCount} video(s)`);
    y -= 6;

    // Integridade Criptográfica (ADR 7 / C12)
    addLine('4. INTEGRIDADE CRIPTOGRAFICA (SHA-256)', 12, true);
    addField('Arquivo de Evidencia', `${data.evidenceFileName} (${data.evidenceSizeBytes} bytes)`);
    addField('SHA-256 da Evidencia', data.evidenceSha256);
    if (data.manifestSha256) {
      addField('SHA-256 do Manifesto', data.manifestSha256);
    }
    addRule();
    addLine(
      'Integridade verificada automaticamente antes da emissao deste relatorio (ADR 7 / C12).',
      9,
      false
    );

    const streamContent = commands.join('\n') + '\n';
    const streamBuffer = Buffer.from(streamContent, 'latin1');

    // Monta objetos PDF 1.4 com tabela xref de offsets exatos em bytes
    const objects: Buffer[] = [
      Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
      Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'),
      Buffer.from(
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
          '/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
        'latin1'
      ),
      Buffer.from('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n', 'latin1'),
      Buffer.from('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n', 'latin1'),
      Buffer.concat([
        Buffer.from(`6 0 obj\n<< /Length ${streamBuffer.length} >>\nstream\n`, 'latin1'),
        streamBuffer,
        Buffer.from('endstream\nendobj\n', 'latin1'),
      ]),
    ];

    const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
    const offsets: number[] = [0];
    let currentOffset = chunks[0].length;

    for (const obj of objects) {
      offsets.push(currentOffset);
      chunks.push(obj);
      currentOffset += obj.length;
    }

    const xrefOffset = currentOffset;
    const xrefLines = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `];
    for (let i = 1; i <= objects.length; i++) {
      xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
    }
    const trailer = [
      xrefLines.join('\n'),
      `trailer`,
      `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
      `startxref`,
      `${xrefOffset}`,
      `%%EOF\n`,
    ].join('\n');

    chunks.push(Buffer.from(trailer, 'latin1'));
    return Buffer.concat(chunks);
  }
}
