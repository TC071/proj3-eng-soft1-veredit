const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapa um valor antes de colocá-lo no HTML do e-mail (nome do usuário, links etc.). */
export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/** Moldura comum dos e-mails do Veridit: HTML simples, sem imagens externas nem anexos. */
export function emailLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
    <p style="margin:0 0 24px;font-size:20px;font-weight:bold">Veridit</p>
    ${bodyHtml}
    <p style="margin:32px 0 0;font-size:12px;color:#71717a">Este é um e-mail automático. Não responda a esta mensagem.</p>
  </div>
</body>
</html>`;
}

/** Data e hora no fuso de Brasília, por extenso (ex.: "4 de dezembro de 2026 às 15:30"). */
export function formatDateTimeBR(isoDate: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(isoDate));
}
