/**
 * Um template de e-mail do C05: assunto, corpo em texto e corpo em HTML, sem anexos (ADR 8).
 *
 * `sensitiveFields` lista os dados que não podem ficar guardados depois do envio
 * (por exemplo, o link de redefinição de senha): o worker os apaga do histórico.
 */
export interface EmailTemplate<Data> {
  subject(data: Data): string;
  text(data: Data): string;
  html(data: Data): string;
  sensitiveFields: ReadonlyArray<keyof Data & string>;
}
