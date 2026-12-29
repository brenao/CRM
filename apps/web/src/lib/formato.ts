export const brl = (v: string | number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const preco = (v: string | number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 4 });
export const num = (v: string | number, casas = 3) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: casas });
export const pct = (v: string | number) => `${num(v, 2)}%`;
export const data = (v: string | null | undefined) => (v ? v.slice(0, 10).split('-').reverse().join('/') : '');
export const quando = (v: string) => new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const cnpj = (v: string) => v.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
export const hoje = (dias = 0) => new Date(Date.now() - 3 * 3600e3 + dias * 864e5).toISOString().slice(0, 10);
export const plural = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
/** "1.234,5" digitado na tela vira "1234.5" para a API. O que não for número segue como está e a API recusa. */
export const paraDecimal = (s: string) => { let v = s.replace(/R\$|\s|%/g, ''); if (v.includes(',')) v = v.replaceAll('.', '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replaceAll('.', ''); return v; };
export const paraTela = (v: string | null | undefined) => (v ? String(v).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',') : '');

export const PERFIL: Record<string, string> = { representante: 'Representante', gerente: 'Gerente regional', diretora: 'Diretora de vendas', atendimento: 'Atendimento', qualidade: 'Qualidade', marketing: 'Marketing', administrador: 'Administrador' };
export const TIPO: Record<string, string> = { confeccao: 'Confecção', marca: 'Marca', lojista: 'Lojista' };
export const SEGMENTO: Record<string, string> = { praia: 'Praia', intima: 'Íntima', esportiva: 'Esportiva', outro: 'Outro' };
export const PAPEL: Record<string, string> = { compras: 'Compras', financeiro: 'Financeiro', qualidade: 'Qualidade', diretoria: 'Diretoria', logistica: 'Logística', outro: 'Outro' };
export const UNIDADE: Record<string, string> = { m: 'Metro', kg: 'Quilo', pc: 'Peça' };
export const PEDIDO: Record<string, string> = { rascunho: 'Rascunho', em_aprovacao: 'Em aprovação', confirmado: 'Confirmado', em_preparacao: 'Em preparação', entregue_parcial: 'Entregue em parte', entregue: 'Entregue', cancelado: 'Cancelado' };
export const PROPOSTA: Record<string, string> = { rascunho: 'Rascunho', enviada: 'Enviada', aceita: 'Aceita', recusada: 'Recusada', vencida: 'Vencida' };
export const AJUSTE: Record<string, string> = { quantidade: 'Quantidade', valor: 'Valor', nota: 'Nota fiscal', lote: 'Lote', outro: 'Outro' };
export const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

export const CANAL: Record<string, string> = { portal: 'Portal', representante: 'Representante', email: 'E-mail', telefone: 'Telefone', reclame_aqui: 'Reclame Aqui', consumidor_gov: 'Consumidor.gov.br', procon: 'Procon', interno: 'CRM' };
export const CASO: Record<string, string> = { novo: 'Novo', triagem: 'Triagem', analise: 'Em análise', aguardando_cliente: 'Aguarda cliente', solucao_proposta: 'Solução proposta', encerrado: 'Encerrado', unido: 'Unido a outro', cancelado: 'Cancelado' };
export const CATEGORIA: Record<string, string> = { qualidade: 'Qualidade', entrega: 'Entrega', comercial: 'Comercial', financeiro: 'Financeiro', atendimento: 'Atendimento' };
export const GRAVIDADE: Record<string, string> = { baixa: 'Baixa', media: 'Média', critica: 'Crítica' };
export const SOLUCAO: Record<string, string> = { troca: 'Troca', credito: 'Crédito', reposicao: 'Reposição', explicacao: 'Explicação' };
export const FORMA: Record<string, string> = { email: 'E-mail', telefone: 'Telefone', whatsapp: 'WhatsApp', visita: 'Visita' };
export const SAUDE: Record<string, string> = { boa: 'Boa', atencao: 'Atenção', risco: 'Em risco' };
export const COMPRAS: Record<string, string> = { crescendo: 'Comprando mais', estavel: 'Estável', queda: 'Comprando menos', parada: 'Parou de comprar' };
export const QUEDA: Record<string, string> = { detectada: 'Sem contato', em_contato: 'Em contato', em_recuperacao: 'Em recuperação', recuperada: 'Recuperada', perdida: 'Perdida' };
export const LEAD: Record<string, string> = { novo: 'Novo', em_contato: 'Em contato', qualificado: 'Qualificado', convertido: 'Virou cliente', desqualificado: 'Desqualificado' };
export const ORIGEM: Record<string, string> = { site: 'Site', feira: 'Feira', indicacao: 'Indicação', representante: 'Representante', telefone: 'Telefone' };
export const DESCARTE: Record<string, string> = { sem_volume: 'Sem volume mínimo', sem_retorno: 'Sem retorno', fora_do_perfil: 'Fora do perfil', ja_atendido: 'Já atendido por outro cadastro' };
export const ETAPA: Record<string, string> = { necessidade: 'Necessidade', amostra: 'Amostra', proposta: 'Proposta', negociacao: 'Negociação', ganha: 'Ganha', perdida: 'Perdida' };
export const PERDA: Record<string, string> = { preco: 'Preço', prazo: 'Prazo', qualidade: 'Qualidade', estoque: 'Falta de estoque', credito: 'Crédito', concorrente: 'Concorrente', colecao_cancelada: 'Coleção cancelada', reclamacao: 'Reclamação não resolvida' };
/** "2026-03" vira "mar/26". */
export const mes = (v: string) => `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(v.slice(5, 7)) - 1]}/${v.slice(2, 4)}`;
/** Valor grande sem centavos, para painéis. */
export const reais = (v: string | number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const tamanho = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${num(b / 1e6, 1)} MB`);
