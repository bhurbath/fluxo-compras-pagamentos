-- Saldo do adiantamento em "Compras pelo solicitante": ao anexar a NF, o
-- solicitante pode programar o pagamento do saldo, que o Financeiro paga na
-- mesma solicitação depois de confirmar a baixa.
ALTER TYPE "StatusSolicitacao" ADD VALUE 'AGUARDANDO_PAGAMENTO_SALDO';

-- AlterTable
ALTER TABLE "solicitacoes" ADD COLUMN     "valorSaldo" DECIMAL(12,2),
ADD COLUMN     "saldoDataVencimento" TIMESTAMP(3),
ADD COLUMN     "saldoMetodoPagamento" "MetodoPagamento",
ADD COLUMN     "saldoDadosPagamento" TEXT,
ADD COLUMN     "saldoComprovanteUrls" TEXT[] DEFAULT ARRAY[]::TEXT[];
