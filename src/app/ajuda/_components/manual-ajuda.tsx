import type { ReactNode } from "react";
import Link from "next/link";

// Manual do usuário. Conteúdo estático, escrito à mão a partir das telas e
// das regras de src/lib/workflow.ts: quando uma regra ou o texto de um botão
// mudar, atualize aqui também (os rótulos entre aspas são os da tela).
// Separado de page.tsx (que só cuida do login) para poder ser renderizado em
// teste sem sessão Microsoft.

const SECOES = [
  { id: "primeiros-passos", titulo: "Primeiros passos" },
  { id: "fluxo", titulo: "Como funciona o fluxo" },
  { id: "solicitante", titulo: "Para quem solicita" },
  { id: "tipos", titulo: "Tipos de compra" },
  { id: "aprovador", titulo: "Para quem aprova" },
  { id: "comprador", titulo: "Para quem compra" },
  { id: "financeiro", titulo: "Para o Financeiro" },
  { id: "status", titulo: "O que significa cada status" },
  { id: "emails", titulo: "E-mails do sistema" },
  { id: "duvidas", titulo: "Dúvidas e problemas comuns" },
];

function Secao({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <section id={id} className="ajuda-secao">
      <h2 className="section-title">{titulo}</h2>
      {children}
    </section>
  );
}

function Duvida({ pergunta, children }: { pergunta: string; children: ReactNode }) {
  return (
    <details className="ajuda-duvida">
      <summary>{pergunta}</summary>
      <div>{children}</div>
    </details>
  );
}

export function ManualAjuda() {
  return (
    <main className="shell">
      <div className="shell-inner" style={{ maxWidth: "52rem" }}>
        <div className="panel ajuda">
          <h1 className="page-title">Manual do sistema</h1>
          <p className="subtitle">
            Como solicitar, aprovar, comprar e pagar pelo Fluxo de Compras e Pagamentos. Use o
            índice para ir direto à parte que é sua.
          </p>

          <nav className="ajuda-indice" aria-label="Índice">
            <p className="muted-xs ajuda-rotulo">Índice</p>
            <ol>
              {SECOES.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="link">
                    {s.titulo}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <Secao id="primeiros-passos" titulo="Primeiros passos">
            <ul>
              <li>
                Entre com <strong>&quot;Entrar com Microsoft&quot;</strong>, usando a mesma conta do
                e-mail da empresa. Não existe senha própria do sistema.
              </li>
              <li>
                Na tela inicial ficam o botão <strong>&quot;Nova solicitação de compra&quot;</strong>{" "}
                e os atalhos <strong>&quot;Minhas solicitações&quot;</strong> e{" "}
                <strong>&quot;Pendentes de mim&quot;</strong>.
              </li>
              <li>
                <strong>&quot;Pendentes de mim&quot;</strong> junta tudo o que está esperando uma
                ação sua, seja como aprovador, comprador ou Financeiro. Vale olhar todo dia.
              </li>
              <li>
                Quem é responsável ou diretor de um departamento também vê{" "}
                <strong>&quot;Solicitações do meu departamento&quot;</strong>. Quem é do Financeiro
                vê a seção <strong>Financeiro</strong>, com consultas, exportação, SLA e cadastros.
              </li>
              <li>
                Para criar solicitações, seu usuário precisa ter um departamento. Se aparecer o aviso
                de que você não tem departamento definido, peça ao Financeiro para configurar em
                Cadastros &gt; Funcionários.
              </li>
            </ul>
          </Secao>

          <Secao id="fluxo" titulo="Como funciona o fluxo">
            <p>Uma solicitação comum passa por estas etapas:</p>
            <ol className="ajuda-passos">
              <li>
                <strong>Solicitação.</strong> Quem precisa da compra preenche e envia.
              </li>
              <li>
                <strong>Aprovação.</strong> O responsável do departamento aprova (nível 1). Se o valor
                pedir, o diretor aprova em seguida (nível 2).
              </li>
              <li>
                <strong>Compra.</strong> O comprador designado faz a compra, confirma no sistema e
                anexa a nota fiscal.
              </li>
              <li>
                <strong>Pagamento.</strong> O Financeiro registra o pagamento com a data prevista e
                depois anexa o comprovante.
              </li>
            </ol>
            <p>
              Cada passo avisa por e-mail quem precisa agir em seguida, e tudo fica registrado no{" "}
              <strong>Histórico</strong> da solicitação, com data, hora e quem fez.
            </p>
            <p className="muted">
              Alguns tipos de compra pulam etapas, por exemplo RDV e Caixa Interno não passam por
              aprovação, e pagamentos diretos não têm etapa de compra. Veja{" "}
              <a href="#tipos" className="link">
                Tipos de compra
              </a>
              .
            </p>
          </Secao>

          <Secao id="solicitante" titulo="Para quem solicita">
            <h3 className="ajuda-subtitulo">Criar uma solicitação</h3>
            <ol className="ajuda-passos">
              <li>
                Clique em <strong>&quot;Nova solicitação de compra&quot;</strong>.
              </li>
              <li>
                Escolha o <strong>Tipo de compra</strong> primeiro: os campos do formulário mudam
                conforme o tipo.
              </li>
              <li>
                Preencha os campos. O departamento não aparece no formulário: a solicitação usa o
                departamento do seu cadastro.
              </li>
              <li>
                Anexe a cotação, nota ou o que o tipo pedir. Todos os campos de anexo aceitam vários
                arquivos de uma vez (PDF, JPG ou PNG).
              </li>
              <li>
                Clique em <strong>&quot;Enviar&quot;</strong> para mandar para aprovação, ou em{" "}
                <strong>&quot;Salvar rascunho&quot;</strong> para terminar depois.
              </li>
            </ol>

            <h3 className="ajuda-subtitulo">Rascunho</h3>
            <p>
              Só você vê seus rascunhos. Abra o rascunho em &quot;Minhas solicitações&quot; para
              editar, enviar ou <strong>&quot;Excluir&quot;</strong>. A exclusão de rascunho é
              definitiva. O rascunho também exige os campos obrigatórios preenchidos.
            </p>

            <h3 className="ajuda-subtitulo">Acompanhar</h3>
            <p>
              Em <strong>&quot;Minhas solicitações&quot;</strong> dá para filtrar por período,
              status e descrição. Clique em <strong>&quot;Ver&quot;</strong> para abrir os detalhes
              e o histórico completo.
            </p>

            <h3 className="ajuda-subtitulo">Corrigir antes da aprovação</h3>
            <p>
              Enquanto a solicitação aguarda aprovação, você pode alterá-la em{" "}
              <strong>&quot;Editar antes da aprovação&quot;</strong> e clicar em{" "}
              <strong>&quot;Salvar e reenviar&quot;</strong>. A aprovação recomeça do zero, a partir
              do primeiro aprovador. Nessa fase também é possível{" "}
              <strong>&quot;Excluir solicitação&quot;</strong>; o aprovador é avisado. Depois da
              aprovação final, não dá mais para editar nem excluir.
            </p>

            <h3 className="ajuda-subtitulo">Solicitação rejeitada</h3>
            <p>
              Você recebe um e-mail com o motivo. Abra a solicitação, ajuste o que foi pedido em{" "}
              <strong>&quot;Editar e reenviar&quot;</strong> e clique em{" "}
              <strong>&quot;Salvar e reenviar&quot;</strong>. Se não for mais corrigir, use{" "}
              <strong>&quot;Encerrar solicitação&quot;</strong>: ela fica como Cancelada, sem volta.
            </p>
            <p>
              O mesmo vale quando o Financeiro recusa o pagamento de uma solicitação sem etapa de
              compra: corrija em <strong>&quot;Corrigir e reenviar para pagamento&quot;</strong> ou
              encerre.
            </p>

            <h3 className="ajuda-subtitulo">Copiar uma solicitação</h3>
            <p>
              Para repetir um pedido parecido, abra a solicitação antiga e clique em{" "}
              <strong>&quot;Copiar solicitação&quot;</strong>. O formulário abre preenchido, mas
              anexos, datas, nº do pedido e nº da RDV não são copiados. Confira o valor antes de
              enviar.
            </p>

            <h3 className="ajuda-subtitulo">Anexos</h3>
            <ul>
              <li>Formatos aceitos: PDF, JPG ou PNG. Despesa de pessoal aceita também CSV e Excel.</li>
              <li>
                O total de arquivos de um mesmo envio precisa caber em <strong>10 MB</strong>.
                Arquivos grandes (fotos de celular, PDFs escaneados) podem passar disso: reduza o
                tamanho ou envie em partes, editando a solicitação.
              </li>
              <li>
                Ao editar, os arquivos novos são <strong>acrescentados</strong> aos que já existem.
                Para trocar todos, marque &quot;Substituir os anexos já enviados&quot;.
              </li>
              <li>
                Se o envio der erro, os textos continuam preenchidos, mas os arquivos precisam ser
                selecionados de novo.
              </li>
            </ul>
          </Secao>

          <Secao id="tipos" titulo="Tipos de compra">
            <p>
              O tipo de compra decide quais campos aparecem e por quais etapas a solicitação passa.
            </p>
            <div style={{ overflowX: "auto" }}>
              <table className="table-base ajuda-tabela">
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Quando usar e o que muda</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Compras pelo solicitante</td>
                    <td>
                      Você mesmo faz a compra (é o comprador). Pede{" "}
                      <strong>Data de vencimento</strong> de pelo menos{" "}
                      <strong>5 dias úteis</strong> depois de hoje (fins de semana não contam).
                      Com forma de pagamento <strong>Adiantamento</strong>, depois da aprovação vai
                      direto ao Financeiro; depois do pagamento você envia a documentação de baixa
                      (notas, recibos) em &quot;Anexar documentação de baixa do adiantamento&quot;.
                      Se o adiantamento foi só uma parte (ex.: 50% de sinal), marque{" "}
                      <strong>&quot;Há saldo a pagar&quot;</strong> e informe o valor, o vencimento
                      e o método de pagamento do saldo; o Financeiro paga o saldo na mesma
                      solicitação, sem nova aprovação.
                    </td>
                  </tr>
                  <tr>
                    <td>Compras no Mercado Livre</td>
                    <td>
                      Não pede fornecedor nem forma de pagamento. O comprador informa a{" "}
                      <strong>previsão de chegada</strong> ao confirmar. Não exige comprovante de
                      pagamento.
                    </td>
                  </tr>
                  <tr>
                    <td>Compras no cartão de crédito</td>
                    <td>
                      O comprador informa a previsão de chegada ao confirmar. Não exige comprovante
                      de pagamento.
                    </td>
                  </tr>
                  <tr>
                    <td>Despesa de Pessoal</td>
                    <td>
                      Folha, encargos, benefícios e afins. Pede categoria, data de vencimento e pelo
                      menos um anexo. <strong>Não passa por aprovação</strong> nem tem etapa de
                      compra: vai direto ao Financeiro.
                    </td>
                  </tr>
                  <tr>
                    <td>RDV</td>
                    <td>
                      Reembolso de despesas de viagem, já aprovado pelo gestor no outro sistema.
                      Pede nome do colaborador, nº e data da RDV, valores e o anexo da RDV. O{" "}
                      <strong>Valor Total</strong> precisa ser igual a &quot;Valor a reembolsar&quot;
                      + &quot;Valor pago no Cartão ONFLY&quot;. Não passa por aprovação. Sem valor a
                      reembolsar, não exige comprovante.
                    </td>
                  </tr>
                  <tr>
                    <td>Caixa Interno</td>
                    <td>
                      Prestação de contas de despesa já paga pelo caixa. Pede data da despesa,
                      centro de custo, centro de resultado, conta contábil e anexo. Não passa por
                      aprovação nem pede comprovante.
                    </td>
                  </tr>
                  <tr>
                    <td>Recarga Fundo Fixo e Recarga ONFLY</td>
                    <td>
                      Pede data de vencimento, valor e o PIX para depósito. Passa pela{" "}
                      <strong>aprovação normal</strong>, não tem etapa de compra e não pede
                      comprovante. Escolha o tipo certo: só a <strong>Recarga Fundo Fixo</strong>{" "}
                      entra no saldo do controle de fundo fixo.
                    </td>
                  </tr>
                  <tr>
                    <td>Adiantamento para Compras Industriais</td>
                    <td>
                      Pede fornecedor, CNPJ, valor, vencimento, nº do pedido e descrição. Passa pela
                      aprovação normal e vai direto ao Financeiro, sem etapa de compra.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 className="ajuda-subtitulo">Pagamento direto (sem compra)</h3>
            <p>
              No formulário padrão, marque{" "}
              <strong>
                &quot;Esta solicitação não envolve compra — é só pagamento direto&quot;
              </strong>{" "}
              para guias, taxas, encargos e outras contas que só precisam ser pagas. Anexe a
              documentação e informe CNPJ/CPF, método e dados de pagamento. Depois da aprovação ela
              vai direto ao Financeiro.
            </p>
            <p>
              Em <strong>compras no cartão de crédito</strong> com forma de pagamento{" "}
              <strong>Adiantamento</strong>, essa opção não aparece: a nota fiscal ainda não existe.
              A solicitação segue para o comprador, que confirma a compra (você recebe um e-mail) e
              depois anexa a nota fiscal. Aí o Financeiro registra o pagamento e a solicitação é
              encerrada, sem comprovante.
            </p>
          </Secao>

          <Secao id="aprovador" titulo="Para quem aprova">
            <ol className="ajuda-passos">
              <li>
                Você recebe um e-mail e a solicitação aparece em{" "}
                <strong>&quot;Pendentes de mim&quot;</strong>, em &quot;Nível 1 (responsável do
                departamento)&quot; ou &quot;Nível 2 (diretor)&quot;.
              </li>
              <li>
                Clique em <strong>&quot;Revisar&quot;</strong>, confira os dados e os anexos.
              </li>
              <li>
                Clique em <strong>&quot;Aprovar&quot;</strong>, ou escreva o{" "}
                <strong>Motivo da rejeição</strong> e clique em{" "}
                <strong>&quot;Rejeitar&quot;</strong>. O motivo vai por e-mail para o solicitante.
              </li>
            </ol>
            <h3 className="ajuda-subtitulo">Quem aprova o quê</h3>
            <ul>
              <li>
                <strong>Alçada:</strong> o valor da solicitação cai numa faixa cadastrada pelo
                Financeiro. A faixa diz se, além do responsável, o diretor também precisa aprovar.
              </li>
              <li>
                Se quem pede é o <strong>responsável</strong> do departamento, a solicitação vai
                direto para o <strong>diretor</strong>, qualquer que seja o valor.
              </li>
              <li>
                Solicitações de <strong>diretores</strong> não passam por aprovação: seguem direto
                para compra ou pagamento.
              </li>
              <li>Despesa de Pessoal, RDV e Caixa Interno nunca passam por aprovação.</li>
            </ul>
            <h3 className="ajuda-subtitulo">Lembrete de aprovação pendente</h3>
            <p>
              Se uma solicitação espera a sua aprovação há <strong>3 dias</strong> ou mais (fins de
              semana contam), você recebe às 8h um e-mail com todas as que estão paradas, e o
              solicitante recebe uma cópia avisando que você foi lembrado. O lembrete se repete a
              cada dia útil até você aprovar ou rejeitar.
            </p>
            <p>
              Em <strong>&quot;Solicitações do meu departamento&quot;</strong> você acompanha tudo o
              que foi pedido nos departamentos que gerencia, em qualquer status, e pode filtrar por
              período, status, tipo de compra, empresa, descrição, fornecedor e solicitante.
            </p>
          </Secao>

          <Secao id="comprador" titulo="Para quem compra">
            <p>
              O comprador é definido automaticamente pela matriz de comprador (departamento + tipo
              de compra). Em &quot;Compras pelo solicitante&quot;, o comprador é quem pediu. Quando
              não há ninguém na matriz, o Financeiro designa manualmente.
            </p>
            <ol className="ajuda-passos">
              <li>
                Você recebe o e-mail &quot;Você foi designado para realizar uma compra&quot; e a
                solicitação aparece em <strong>&quot;Pendentes de mim&quot;</strong>, em
                &quot;Compras (comprador designado)&quot;.
              </li>
              <li>
                Faça a compra e clique em <strong>&quot;Confirmar compra&quot;</strong>. Em Mercado
                Livre e cartão de crédito, informe a <strong>Previsão de chegada</strong>.
              </li>
              <li>
                Se não der para comprar (item indisponível, preço mudou), escreva o motivo e clique em{" "}
                <strong>&quot;Não foi possível comprar&quot;</strong>. A solicitação volta para o
                solicitante corrigir.
              </li>
              <li>
                Com a nota em mãos, preencha{" "}
                <strong>&quot;Anexar nota fiscal e enviar para pagamento&quot;</strong>: nota fiscal
                (e boleto, se houver), CNPJ/CPF do fornecedor, método e dados de pagamento. Clique
                em <strong>&quot;Enviar para pagamento&quot;</strong>.
              </li>
            </ol>
            <p>
              Se o Financeiro recusar o pagamento, você recebe o motivo por e-mail. Corrija em{" "}
              <strong>&quot;Corrigir e reenviar para pagamento&quot;</strong> ou, se não for seguir
              com ela, <strong>&quot;Encerrar solicitação&quot;</strong>.
            </p>
          </Secao>

          <Secao id="financeiro" titulo="Para o Financeiro">
            <h3 className="ajuda-subtitulo">Fila do dia a dia</h3>
            <p>
              Em <strong>&quot;Pendentes de mim&quot;</strong> aparecem as seções do Financeiro:
              designação de comprador, aprovação de pagamento, confirmar comprovante, confirmar
              baixa de adiantamento e pagar saldo de adiantamento.
            </p>
            <ul>
              <li>
                <strong>Designar comprador:</strong> quando a matriz não tem comprador para o
                departamento e tipo, escolha o <strong>Comprador</strong> e clique em{" "}
                <strong>&quot;Designar&quot;</strong>.
              </li>
              <li>
                <strong>Registrar pagamento:</strong> informe a{" "}
                <strong>Data prevista do pagamento</strong> e clique em{" "}
                <strong>&quot;Registrar pagamento&quot;</strong>. Para devolver, escreva o{" "}
                <strong>Motivo da recusa</strong> e clique em <strong>&quot;Recusar&quot;</strong>.
              </li>
              <li>
                <strong>Comprovante:</strong> anexe o comprovante e clique em{" "}
                <strong>&quot;Confirmar comprovante&quot;</strong>. O solicitante recebe o link por
                e-mail. Se não houver comprovante, use{" "}
                <strong>&quot;Dar baixa sem comprovante&quot;</strong>.
              </li>
              <li>
                Mercado Livre, cartão de crédito, Caixa Interno, Fundo Fixo e RDV sem valor a
                reembolsar vão direto para <strong>Pago</strong> ao registrar o pagamento, sem pedir
                comprovante.
              </li>
              <li>
                <strong>Baixa de adiantamento:</strong> depois que o solicitante envia a
                documentação, confira e clique em <strong>&quot;Confirmar baixa&quot;</strong>.
                Se ele informou um saldo a pagar, a solicitação vai para{" "}
                <strong>Aguardando pagamento do saldo</strong>.
              </li>
              <li>
                <strong>Saldo de adiantamento:</strong> valor, vencimento e dados do saldo aparecem
                nos detalhes. Depois de pagar, anexe o comprovante e clique em{" "}
                <strong>&quot;Registrar pagamento do saldo&quot;</strong> (sem arquivo, é baixa sem
                comprovante).
              </li>
            </ul>

            <h3 className="ajuda-subtitulo">Consultas e relatórios</h3>
            <ul>
              <li>
                <strong>Consultar solicitações:</strong> todas as solicitações enviadas, com filtro
                por período, departamento, status, tipo de compra e empresa. Descrição, fornecedor
                e solicitante aceitam só um trecho do texto (ex.: &quot;chop&quot;). Os filtros
                valem juntos; <strong>&quot;Limpar filtros&quot;</strong> volta a mostrar tudo.
              </li>
              <li>
                <strong>Exportar solicitações:</strong> gera um arquivo CSV (abre no Excel) com os
                mesmos filtros.
              </li>
              <li>
                <strong>SLA de aprovação e pagamento:</strong> quanto tempo cada etapa leva, por
                tipo, por gestor e por mês, e a fila parada agora. O{" "}
                <strong>SLA Registro Financeiro</strong> conta só dias úteis: sábados, domingos,
                feriados nacionais e Carnaval não entram.
              </li>
              <li>
                <strong>Controle de fundo fixo:</strong> extrato do fundo fixo, com saldo atual. Entram
                as Recargas Fundo Fixo pagas, saem as prestações de contas de Caixa Interno
                confirmadas, cada uma na data da recarga ou da despesa. O que ainda está no fluxo
                aparece como pendente, junto com o saldo projetado. O saldo inicial e os ajustes da
                conferência do caixa são lançados na própria tela. Pagamentos recusados não entram.
              </li>
              <li>
                <strong>Solicitar recarga (no controle de fundo fixo):</strong> informe o valor, o
                vencimento e o PIX e clique em &quot;Solicitar recarga&quot;. O sistema gera um PDF com o
                saldo logo após a última recarga, as despesas de caixa interno desde então
                (confirmadas e aguardando) e o saldo final, anexa à solicitação de Recarga Fundo
                Fixo e envia para aprovação. Antes de pedir, dá para abrir a prévia do PDF. Enquanto
                houver uma recarga pedida e ainda não paga, não é possível pedir outra.
              </li>
            </ul>

            <h3 className="ajuda-subtitulo">Cadastros</h3>
            <ul>
              <li>
                <strong>Departamentos:</strong> nome, responsável (nível 1) e diretor (nível 2).
                Quem é diretor de algum departamento tem as próprias solicitações dispensadas de
                aprovação.
              </li>
              <li>
                <strong>Funcionários:</strong> departamento de cada pessoa e quem é do Financeiro. A
                pessoa só aparece depois do primeiro login.
              </li>
              <li>
                <strong>Alçada:</strong> faixas de valor e se cada faixa exige o diretor. Toda
                solicitação precisa cair em alguma faixa; sem faixa, o envio é bloqueado.
              </li>
              <li>
                <strong>Tipos de compra:</strong> nome, empresa fixa e as marcações que mudam o
                fluxo (ver{" "}
                <a href="#tipos" className="link">
                  Tipos de compra
                </a>
                ).
              </li>
              <li>
                <strong>Matriz de comprador:</strong> quem compra para cada departamento + tipo de
                compra.
              </li>
              <li>
                <strong>Centros de custo, centros de resultado, contas contábeis, empresas e
                categorias de despesa de pessoal:</strong> as opções que aparecem no formulário.
              </li>
            </ul>
          </Secao>

          <Secao id="status" titulo="O que significa cada status">
            <div style={{ overflowX: "auto" }}>
              <table className="table-base ajuda-tabela">
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Com quem está</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Rascunho</td>
                    <td>Com o solicitante. Ainda não foi enviada; só ele vê.</td>
                  </tr>
                  <tr>
                    <td>Enviado — aguardando aprovação do responsável</td>
                    <td>Com o responsável do departamento (nível 1).</td>
                  </tr>
                  <tr>
                    <td>Aguardando aprovação do diretor</td>
                    <td>Com o diretor do departamento (nível 2).</td>
                  </tr>
                  <tr>
                    <td>Aprovado</td>
                    <td>
                      Com o comprador, para fazer a compra (ou com o Financeiro, se ainda falta
                      designar o comprador).
                    </td>
                  </tr>
                  <tr>
                    <td>Rejeitado</td>
                    <td>Com o solicitante, para corrigir e reenviar ou encerrar.</td>
                  </tr>
                  <tr>
                    <td>Compra confirmada</td>
                    <td>Com o comprador, para anexar a nota fiscal e enviar para pagamento.</td>
                  </tr>
                  <tr>
                    <td>Aguardando pagamento</td>
                    <td>Com o Financeiro, para registrar o pagamento.</td>
                  </tr>
                  <tr>
                    <td>Pagamento recusado</td>
                    <td>
                      Com o comprador (ou o solicitante, se não há compra), para corrigir ou
                      encerrar.
                    </td>
                  </tr>
                  <tr>
                    <td>Aguardando comprovante</td>
                    <td>Pagamento registrado; o Financeiro vai anexar o comprovante.</td>
                  </tr>
                  <tr>
                    <td>Aguardando prestação de contas</td>
                    <td>Adiantamento pago; o solicitante envia a documentação de baixa.</td>
                  </tr>
                  <tr>
                    <td>Aguardando confirmação da baixa</td>
                    <td>Com o Financeiro, para conferir a documentação do adiantamento.</td>
                  </tr>
                  <tr>
                    <td>Aguardando pagamento do saldo</td>
                    <td>Baixa confirmada; o Financeiro vai pagar o saldo informado pelo solicitante.</td>
                  </tr>
                  <tr>
                    <td>Pago</td>
                    <td>Concluída.</td>
                  </tr>
                  <tr>
                    <td>Cancelado</td>
                    <td>Encerrada sem conclusão. Não volta mais.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Secao>

          <Secao id="emails" titulo="E-mails do sistema">
            <p>
              O sistema avisa por e-mail quem precisa agir e mantém o solicitante informado a cada
              passo: envio, aprovação ou rejeição, compra confirmada, envio para pagamento,
              pagamento registrado (com a data prevista) e comprovante disponível. Todo e-mail tem
              o link <strong>&quot;Acessar a solicitação no sistema&quot;</strong>.
            </p>
            <p>
              Os links <strong>&quot;Baixar comprovante&quot;</strong> do e-mail valem por{" "}
              <strong>30 dias</strong>. Depois disso, o comprovante continua disponível na página
              da solicitação.
            </p>
          </Secao>

          <Secao id="duvidas" titulo="Dúvidas e problemas comuns">
            <Duvida pergunta="Encontrei um erro ou tenho uma sugestão de melhoria.">
              <p>
                Clique no botão <strong>&quot;Melhoria ou problema?&quot;</strong>, no canto inferior
                direito de qualquer tela. Escolha se é um problema ou uma melhoria, dê um título e
                descreva o que aconteceu. Se apareceu um &quot;Código do erro&quot;, copie para a
                descrição. O TI é avisado na hora, e você recebe um e-mail quando houver retorno.
                Acompanhe em <strong>Meus chamados</strong>, na página inicial. O Financeiro vê
                todos os chamados e responde pelo <strong>Log de chamados</strong>.
              </p>
            </Duvida>
            <Duvida pergunta="Aparece “Nenhuma faixa de alçada cadastrada cobre esse valor”.">
              <p>
                O valor não está em nenhuma faixa de alçada. Avise o Financeiro para cadastrar a
                faixa; depois é só enviar de novo.
              </p>
            </Duvida>
            <Duvida pergunta="Aparece que meu usuário não tem departamento definido.">
              <p>
                Peça ao Financeiro para definir seu departamento em Cadastros &gt; Funcionários.
              </p>
            </Duvida>
            <Duvida pergunta="O envio falhou depois que anexei arquivos.">
              <p>
                Confira o formato (PDF, JPG ou PNG) e o tamanho: o total de um envio precisa caber
                em 10 MB. Os textos continuam preenchidos, mas selecione os arquivos de novo.
              </p>
            </Duvida>
            <Duvida pergunta="Um link de anexo dentro do sistema parou de abrir.">
              <p>
                Por segurança, os links de anexo dentro do sistema expiram em pouco tempo. Recarregue
                a página da solicitação para gerar links novos.
              </p>
            </Duvida>
            <Duvida pergunta="Aparece “Essa solicitação foi alterada por outra ação enquanto isso”.">
              <p>
                Outra pessoa agiu na mesma solicitação ao mesmo tempo que você. Atualize a página
                para ver como ela está agora e, se ainda fizer sentido, tente de novo.
              </p>
            </Duvida>
            <Duvida pergunta="Errei uma solicitação que já foi aprovada.">
              <p>
                Depois da aprovação final não dá para editar. Fale com o comprador ou com o
                Financeiro para combinar a correção. Se for preciso abrir outra, use &quot;Copiar
                solicitação&quot; para começar uma nova já preenchida.
              </p>
            </Duvida>
            <Duvida pergunta="Não estou vendo uma solicitação que eu deveria ver.">
              <p>
                Cada pessoa vê as próprias solicitações e as que passam por ela (como aprovador,
                comprador ou Financeiro). Gestores veem as do departamento em &quot;Solicitações do
                meu departamento&quot;. Rascunhos só o autor vê.
              </p>
            </Duvida>
            <Duvida pergunta="Apareceu “Ocorreu um erro inesperado”.">
              <p>
                Clique em &quot;Tentar de novo&quot;. Se continuar, anote o{" "}
                <strong>Código do erro</strong> mostrado na tela e envie ao Financeiro, junto com o
                que você estava fazendo.
              </p>
            </Duvida>
          </Secao>

          <p style={{ marginTop: "2rem" }}>
            <Link href="/" className="link">
              &larr; Voltar
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
