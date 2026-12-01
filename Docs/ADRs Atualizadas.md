ADR1 - Arquitetura baseada em serviços

ADR2 - Autenticação JWT com contexto organizacional (alterada)

ADR3 - Segurança, integridade dos dados, confiabilidade em transações e escalabilidade como prioridades

ADR4 - PostgreSQL compartilhado com isolamento lógico por organização no piloto (alterada)

ADR5 - Autorização por vínculo organizacional e operação (alterada)

ADR6 - Interface web SPA em React

ADR7 - Integridade de evidências compartilhadas e exportadas com SHA-256 (alterada)

ADR8 - Envio assíncrono de e-mails centralizado no serviço de Identidade

ADR9 - Node.js e TypeScript nos módulos de Identidade e Registros (proposta anterior)

ADR10 - Organizações, vínculos e papéis fixos (nova)

ADR11 - Carteira por organização e compartilhamento explícito de evidências (nova)

## Novos requisitos na sprint de nove dias

- **Requisito 1 — Fazer.** Organizações com três papéis fixos definem quem pode gerenciar membros, registrar evidências e consultar. Essa divisão é a base para o compartilhamento seguro no piloto.
- **Requisito 2 — Fazer.** Compartilhar créditos e evidências resolve uma necessidade dos escritórios e reaproveita a carteira, a captura e a consulta já previstas na sprint.
- **Requisito 3 — Adiar como entrega completa.** Banco dedicado para instituições públicas exige provisionamento, migração e testes de restauração. Validar o custo para clientes pequenos também exige medição. O isolamento lógico entre organizações é obrigatório no piloto.
- **Requisito 4 — Adiar.** A instalação própria exige testar atualização e recuperação com a TI da instituição, além de validar a cadeia de custódia e a equivalência probatória entre os ambientes.
