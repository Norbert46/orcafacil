
"use strict";

(async function () {

    const conteudo = document.getElementById("conteudoAprovacao");
    const supabase = window.orcafacilSupabase;

    function criarElemento(tag, texto, classe = "") {
        const elemento = document.createElement(tag);
        elemento.textContent = texto;

        if (classe) elemento.className = classe;

        return elemento;
    }

    function formatarValor(valor) {
        return Number(valor || 0).toLocaleString("pt-PT", {
            style: "currency",
            currency: "EUR"
        });
    }

    function formatarData(data) {
        if (!data) return "—";

        return new Date(data + "T00:00:00").toLocaleDateString("pt-PT");
    }

    try {

        const parametros = new URLSearchParams(window.location.search);
        const token = parametros.get("aprovacao");

        if (!token || !supabase) {
            throw new Error("Link de aprovação inválido.");
        }

        conteudo.textContent = "A consultar orçamento...";

        const { data, error } = await supabase.rpc(
            "orcafacil_consultar_aprovacao",
            { p_token: token }
        );

        if (error) throw error;

        const registo = Array.isArray(data) ? data[0] : data;

        if (!registo || !registo.dados) {
            throw new Error("Este link já não está disponível.");
        }

        const orcamento = registo.dados;

        conteudo.replaceChildren();

        const cabecalho = document.createElement("div");

        cabecalho.append(
            criarElemento("h2", orcamento.empresa || "Profissional"),
            criarElemento("p", "Orçamento n.º " + (orcamento.numero || "—")),
            criarElemento("p", "Data: " + formatarData(orcamento.data))
        );

        conteudo.append(cabecalho);

        const cliente = document.createElement("section");

        cliente.append(
            criarElemento("h3", "Dados do cliente"),
            criarElemento("p", "Nome: " + (orcamento.cliente || "—")),
            criarElemento("p", "NIF: " + (orcamento.nif || "—"))
        );

        conteudo.append(cliente);

        const trabalhos = document.createElement("section");

        trabalhos.append(
            criarElemento("h3", "Trabalhos propostos")
        );

        const tabela = document.createElement("table");

        const cabecalhoTabela = document.createElement("tr");

        ["Descrição", "Quantidade", "Preço", "IVA", "Total"].forEach(texto => {
            cabecalhoTabela.append(criarElemento("th", texto));
        });

        tabela.append(cabecalhoTabela);

        let subtotal = 0;
        let totalIva = 0;

        (orcamento.items || []).forEach(item => {

            const base = Number(item.base || item.preco || 0) *
                Number(item.quantidade || 1);

            const iva = Number(item.iva || 0);

            subtotal += base;
            totalIva += iva;

            const linha = document.createElement("tr");

            [
                item.descricao || "—",
                String(item.quantidade || 1),
                formatarValor(item.base || item.preco),
                formatarValor(iva),
                formatarValor(base + iva)
            ].forEach(texto => {
                linha.append(criarElemento("td", texto));
            });

            tabela.append(linha);
        });

        trabalhos.append(tabela);
        conteudo.append(trabalhos);

        const totais = document.createElement("section");

        totais.append(
            criarElemento("h3", "Resumo"),
            criarElemento("p", "Subtotal: " + formatarValor(subtotal)),
            criarElemento("p", "IVA: " + formatarValor(totalIva)),
            criarElemento("h2", "Total: " + formatarValor(subtotal + totalIva))
        );

        conteudo.append(totais);

        const validade = document.createElement("p");

        validade.textContent =
            "Válido até: " + formatarData(orcamento.validade);

        conteudo.append(validade);

        const estado = document.createElement("p");

        estado.textContent =
            "Estado: " + (registo.estado || "Pendente");

        conteudo.append(estado);

        if (orcamento.notas) {
            conteudo.append(
                criarElemento("h3", "Observações"),
                criarElemento("p", orcamento.notas)
            );
        }

        if (registo.mensagem_cliente) {
            conteudo.append(
                criarElemento("h3", "Mensagem do cliente"),
                criarElemento("p", registo.mensagem_cliente)
            );
        }


        if (registo.estado === "Pendente") {

            const areaResposta = document.createElement("section");

            areaResposta.append(
                criarElemento("h3", "A sua decisão")
            );

            const mensagem = document.createElement("textarea");
            mensagem.id = "mensagemCliente";
            mensagem.maxLength = 2000;
            mensagem.rows = 4;
            mensagem.placeholder = "Pode deixar uma mensagem (opcional)...";
            mensagem.style.width = "100%";

            const contador = criarElemento("p", "0 / 2000 caracteres");

            mensagem.addEventListener("input", () => {
                contador.textContent = mensagem.value.length + " / 2000 caracteres";
            });

            const botoes = document.createElement("div");

            const botaoAprovar = criarElemento("button", "Aprovar orçamento");
            const botaoRejeitar = criarElemento("button", "Rejeitar orçamento");

            botaoAprovar.type = "button";
            botaoRejeitar.type = "button";

            botaoAprovar.addEventListener("click", () => responder("Aprovado"));
            botaoRejeitar.addEventListener("click", () => responder("Rejeitado"));

            async function responder(decisao) {

                const confirmacao = window.confirm(
                    "Tem a certeza de que pretende " +
                    (decisao === "Aprovado" ? "aprovar" : "rejeitar") +
                    " este orçamento?"
                );

                if (!confirmacao) return;

                botaoAprovar.disabled = true;
                botaoRejeitar.disabled = true;

                try {

                    const { data, error } = await supabase.rpc(
                        "orcafacil_responder_aprovacao",
                        {
                            p_token: token,
                            p_estado: decisao,
                            p_mensagem: mensagem.value.trim() || null
                        }
                    );

                    if (error) throw error;

                    if (data !== true) {
                        throw new Error("Não foi possível registar a resposta.");
                    }

                    areaResposta.replaceChildren(
                        criarElemento(
                            "h3",
                            decisao === "Aprovado"
                                ? "Orçamento aprovado com sucesso!"
                                : "Orçamento rejeitado."
                        )
                    );

                } catch (erro) {

                    alert(erro.message || "Ocorreu um erro.");

                    botaoAprovar.disabled = false;
                    botaoRejeitar.disabled = false;
                }
            }

            botoes.append(botaoAprovar, botaoRejeitar);

            areaResposta.append(mensagem, contador, botoes);
            conteudo.append(areaResposta);
        }


    } catch (erro) {

        console.error(erro);

        conteudo.textContent =
            erro.message || "Não foi possível consultar o orçamento.";

    }

})();
