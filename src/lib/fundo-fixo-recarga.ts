import type { Usuario } from "@prisma/client";
import { paraDecimal } from "@/lib/decimal";
import { formatarReais } from "@/lib/format";
import {
  centavos,
  obterDemonstrativoRecarga,
  obterPadroesRecarga,
  parseDataCalendario,
} from "@/lib/fundo-fixo";
import { gerarPdfDemonstrativoRecarga } from "@/lib/fundo-fixo-pdf";
import { uploadAnexo } from "@/lib/storage";
import { criarSolicitacao, enviarSolicitacao } from "@/lib/workflow";

// Botão "Solicitar recarga" do controle de fundo fixo: gera o demonstrativo
// desde a última recarga (PDF), cria a solicitação do tipo marcado como
// "entra no controle de fundo fixo" com o PDF anexado e já a envia para
// aprovação, como qualquer recarga pedida pelo formulário normal.

export type PedidoRecargaInput = {
  valor: string;
  dataVencimento: string; // yyyy-mm-dd
  pix: string;
  empresaId: string;
  // Quanto do saldo está em dinheiro; o resto do saldo projetado (saldo
  // final do demonstrativo) está em conta.
  saldoDinheiro: string;
};

export type ResultadoPedidoRecarga = {
  solicitacaoId: string;
  // Preenchido quando a solicitação foi criada, mas o envio para aprovação
  // falhou (ex.: valor fora de toda faixa de alçada) — ela fica em rascunho.
  erroEnvio?: string;
};

export async function solicitarRecargaFundoFixo(
  input: PedidoRecargaInput,
  usuario: Usuario,
  // Injetável só para os testes não dependerem do Storage de verdade.
  enviarAnexo: (arquivo: File, solicitacaoId: string) => Promise<string> = uploadAnexo
): Promise<ResultadoPedidoRecarga> {
  if (!usuario.flagFinanceiro) {
    throw new Error("Só o Financeiro pode solicitar a recarga do fundo fixo por aqui.");
  }
  if (!usuario.departamentoId) {
    throw new Error(
      "Seu usuário ainda não tem um departamento definido — configure em Cadastros > Funcionários."
    );
  }

  const padroes = await obterPadroesRecarga();
  if (!padroes.tipo) {
    throw new Error(
      padroes.quantidadeTipos === 0
        ? "Nenhum tipo de compra está marcado como \"entra no controle de fundo fixo\"."
        : "Mais de um tipo de compra está marcado como \"entra no controle de fundo fixo\" — deixe só um."
    );
  }

  const valor = paraDecimal(input.valor.trim().replace(",", "."), "O valor da recarga");
  if (!valor.isFinite() || valor.lte(0)) {
    throw new Error("O valor da recarga precisa ser maior que zero.");
  }
  const dataVencimento = parseDataCalendario(input.dataVencimento);
  if (!dataVencimento) {
    throw new Error("Informe uma data de vencimento válida.");
  }
  const pix = input.pix.trim();
  if (!pix) {
    throw new Error("O PIX para depósito é obrigatório.");
  }

  const saldoDinheiro = paraDecimal(
    input.saldoDinheiro.trim().replace(",", "."),
    "O saldo em dinheiro"
  );
  if (!saldoDinheiro.isFinite() || saldoDinheiro.lt(0)) {
    throw new Error("Informe o saldo em dinheiro (zero se não houver).");
  }

  const demonstrativo = await obterDemonstrativoRecarga();
  const saldoDinheiroCentavos = centavos(saldoDinheiro);
  // Recalculado aqui, não lido da tela: saldo projetado − saldo em dinheiro.
  const valorEmContaCentavos = demonstrativo.saldoFinalCentavos - saldoDinheiroCentavos;
  if (demonstrativo.recargaPendente) {
    throw new Error(
      "Já existe uma recarga do fundo fixo pedida e ainda não paga. Aguarde o pagamento dela antes de pedir outra."
    );
  }

  const pdf = await gerarPdfDemonstrativoRecarga(demonstrativo, {
    solicitante: usuario.nome,
    valorRecargaCentavos: centavos(valor),
    dataVencimento,
    saldoDinheiroCentavos,
    geradoEm: new Date(),
  });
  const arquivo = new File(
    [Buffer.from(pdf)],
    `demonstrativo-fundo-fixo-${input.dataVencimento}.pdf`,
    { type: "application/pdf" }
  );
  const caminho = await enviarAnexo(arquivo, crypto.randomUUID());

  const reais = (c: number) => formatarReais(c / 100);
  const solicitacao = await criarSolicitacao({
    solicitanteId: usuario.id,
    departamentoId: usuario.departamentoId,
    tipoCompraId: padroes.tipo.id,
    descricao: "",
    valor: valor.toFixed(2),
    empresaId: input.empresaId || null,
    dataVencimento: input.dataVencimento,
    dadosPagamento: pix,
    notaFiscalUrls: [caminho],
    informacoesComplementares:
      `Saldo inicial (após a última recarga): ${reais(demonstrativo.saldoInicialCentavos)}. ` +
      `Despesas do período: ${reais(demonstrativo.despesasCentavos)}` +
      (demonstrativo.despesasAguardandoCentavos
        ? ` (${reais(demonstrativo.despesasAguardandoCentavos)} aguardando confirmação)`
        : "") +
      ". " +
      (demonstrativo.ajustesCentavos ? `Ajustes: ${reais(demonstrativo.ajustesCentavos)}. ` : "") +
      `Saldo final: ${reais(demonstrativo.saldoFinalCentavos)} ` +
      `(em dinheiro: ${reais(saldoDinheiroCentavos)}; em conta: ${reais(valorEmContaCentavos)}). ` +
      "Detalhes no demonstrativo anexo.",
  });

  try {
    await enviarSolicitacao(solicitacao.id);
  } catch (error) {
    return {
      solicitacaoId: solicitacao.id,
      erroEnvio: error instanceof Error ? error.message : "Erro ao enviar para aprovação.",
    };
  }
  return { solicitacaoId: solicitacao.id };
}
