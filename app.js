
"use strict";

// ==========================================
// ORÇAFÁCIL - APLICAÇÃO PRINCIPAL
// Versão com armazenamento Supabase por utilizador
// ==========================================

(() => {
    const supabaseDados = window.orcafacilSupabase;

    const form = document.getElementById("formOrcamento");
    const linhas = document.getElementById("linhas");
    const mensagem = document.getElementById("mensagem");

    const CHAVE_PROFISSIONAL = "orcafacil_profissional";
    const CHAVE_RASCUNHO = "orcafacil_rascunho";
    const CHAVE_HISTORICO = "orcafacil_historico";
    const CHAVE_CONTADOR = "orcafacil_contador";
    const CHAVE_CLIENTES = "orcafacil_clientes";

    const CHAVES_BACKUP = [
        CHAVE_PROFISSIONAL,
        CHAVE_RASCUNHO,
        CHAVE_HISTORICO,
        CHAVE_CONTADOR,
        CHAVE_CLIENTES
    ];

    let utilizadorNuvemId = null;
    let dadosNuvemCarregados = false;
    let eventosInstalados = false;
    let aRestaurarDados = false;
    let orcamentoAtualId = null;
    let seguimentoAtual = null;
    let linkAprovacaoAtual = "";
    let orcamentoAprovacaoAtual = null;
    let temporizadorPerfil = null;
    let temporizadorRascunho = null;

    let cadeiaGravacaoPerfil = Promise.resolve();
    let cadeiaGravacaoRascunho = Promise.resolve();

    // ==========================================
    // FUNÇÕES AUXILIARES
    // ==========================================

    function campo(id) {
        return document.getElementById(id);
    }

    function euros(valor) {
        return Number(valor || 0).toLocaleString("pt-PT", {
            style: "currency",
            currency: "EUR"
        });
    }

    function mostrarMensagem(texto) {
        if (mensagem) mensagem.textContent = texto;
    }

    function exigirNuvem() {
        if (
            !supabaseDados ||
            !utilizadorNuvemId ||
            !dadosNuvemCarregados
        ) {
            throw new Error(
                "A conta ainda não está ligada ao armazenamento na nuvem."
            );
        }
    }

    function lerJSONLocal(chave, valorPadrao) {
        try {
            const valor = localStorage.getItem(chave);
            return valor ? JSON.parse(valor) : valorPadrao;
        } catch (erro) {
            console.error(
                "Não foi possível ler os dados locais:",
                chave,
                erro
            );
            return valorPadrao;
        }
    }

    function guardarJSONLocal(chave, valor) {
        try {
            localStorage.setItem(chave, JSON.stringify(valor));
            return true;
        } catch (erro) {
            console.error(
                "Não foi possível atualizar a cópia local:",
                chave,
                erro
            );
            mostrarMensagem(
                "Não foi possível atualizar a cópia local do navegador."
            );
            return false;
        }
    }

    // ==========================================
    // CARREGAR DADOS DA CONTA NO SUPABASE
    // ==========================================

    async function carregarDadosDaNuvem() {
        if (!supabaseDados) {
            throw new Error(
                "A ligação ao Supabase não está disponível."
            );
        }

        const { data: autenticacao, error: erroAuth } =
            await supabaseDados.auth.getUser();

        if (erroAuth || !autenticacao.user) {
            throw new Error(
                "Não foi possível identificar a conta autenticada."
            );
        }

        utilizadorNuvemId = autenticacao.user.id;

        const [perfil, rascunho, historico, contadores, clientes] =
            await Promise.all([

                supabaseDados
                    .from("orcafacil_perfis")
                    .select("dados")
                    .eq("user_id", utilizadorNuvemId)
                    .maybeSingle(),

                supabaseDados
                    .from("orcafacil_rascunhos")
                    .select("dados")
                    .eq("user_id", utilizadorNuvemId)
                    .maybeSingle(),

                supabaseDados
                    .from("orcafacil_orcamentos")
                    .select("id,numero,dados")
                    .eq("user_id", utilizadorNuvemId),

                supabaseDados
                    .from("orcafacil_contadores")
                    .select("ano,ultimo_numero")
                    .eq("user_id", utilizadorNuvemId),

                supabaseDados
                    .from("orcafacil_clientes")
                    .select("id,nome,nif,telefone,email,morada")
                    .eq("user_id", utilizadorNuvemId)
                    .order("nome")
            ]);

        const resultados = [
            perfil,
            rascunho,
            historico,
            contadores,
            clientes
        ];

        const falha = resultados.find(
            resultado => resultado.error
        );

        if (falha) {
            throw new Error(
                "Não foi possível carregar os dados da nuvem: " +
                falha.error.message
            );
        }


        // PERFIL
        if (perfil.data && perfil.data.dados) {
            guardarJSONLocal(
                CHAVE_PROFISSIONAL,
                perfil.data.dados
            );
        } else {
            localStorage.removeItem(CHAVE_PROFISSIONAL);
        }

        // RASCUNHO
        if (rascunho.data && rascunho.data.dados) {
            guardarJSONLocal(
                CHAVE_RASCUNHO,
                rascunho.data.dados
            );
        } else {
            localStorage.removeItem(CHAVE_RASCUNHO);
        }

        // HISTÓRICO
        const listaHistorico = (historico.data || []).map(registo => {

            const dados = registo.dados || {};

            return {
                ...dados,
                id: registo.id,
                numero: registo.numero || dados.numero,
                atualizadoEm: dados.atualizadoEm || null
            };
        });

        guardarJSONLocal(
            CHAVE_HISTORICO,
            listaHistorico
        );

        // CONTADORES

        const mapaContadores = {};

        (contadores.data || []).forEach(registo => {
            mapaContadores[registo.ano] =
                registo.ultimo_numero;
        });

        guardarJSONLocal(
            CHAVE_CONTADOR,
            mapaContadores
        );
        // CLIENTES
        guardarJSONLocal(
            CHAVE_CLIENTES,
            clientes.data || []
        );
        dadosNuvemCarregados = true;
        atualizarPainelRentabilidade();

        console.log(
            "Dados da conta carregados do Supabase."
        );

    }


    async function carregarBiblioteca() {

        if (!supabaseDados) {
            throw new Error("A ligação ao Supabase não está disponível.");
        }

        if (!utilizadorNuvemId) {
            throw new Error("Não foi possível identificar o utilizador.");
        }

        const { data, error } = await supabaseDados
            .from("orcafacil_biblioteca")
            .select("id, descricao, unidade, custo_unitario, preco_unitario, taxa_iva")
            .eq("user_id", utilizadorNuvemId)
            .order("descricao");

        if (error) {
            throw new Error(
                "Erro ao carregar a biblioteca: " + error.message
            );
        }

        return data || [];
    }


    // ==========================================
    // LOGÓTIPO
    // ==========================================

    function obterLogotipo() {
        return new Promise((resolve, reject) => {

            const input = campo("logotipo");

            const ficheiro = input && input.files
                ? input.files[0]
                : null;

            if (!ficheiro) {
                const dados = lerJSONLocal(
                    CHAVE_PROFISSIONAL,
                    {}
                );

                resolve(dados.logotipo || null);
                return;
            }

            if (
                !["image/png", "image/jpeg"].includes(
                    ficheiro.type
                )
            ) {
                reject(
                    new Error(
                        "Seleciona uma imagem PNG ou JPG."
                    )
                );
                return;
            }

            if (ficheiro.size > 3 * 1024 * 1024) {
                reject(
                    new Error(
                        "O logótipo não pode ultrapassar 3 MB."
                    )
                );
                return;
            }

            const leitor = new FileReader();

            leitor.onload = async () => {
                try {
                    const dados = lerJSONLocal(
                        CHAVE_PROFISSIONAL,
                        {}
                    );

                    dados.logotipo = leitor.result;

                    guardarJSONLocal(
                        CHAVE_PROFISSIONAL,
                        dados
                    );

                    await guardarDadosProfissionalNaNuvem(
                        dados
                    );

                    resolve(leitor.result);

                } catch (erro) {
                    reject(
                        new Error(
                            "Não foi possível guardar o logótipo: " +
                            erro.message
                        )
                    );
                }
            };

            leitor.onerror = () => {
                reject(
                    new Error(
                        "Não foi possível ler o logótipo."
                    )
                );
            };

            leitor.readAsDataURL(ficheiro);
        });
    }

    // ==========================================
    // DATAS E TRABALHOS
    // ==========================================

    function iniciarDatas() {
        const hoje = new Date();

        function formatarData(data) {
            const local = new Date(
                data.getTime() -
                data.getTimezoneOffset() * 60000
            );

            return local.toISOString().slice(0, 10);
        }

        campo("data").value = formatarData(hoje);

        const validade = new Date(hoje);
        validade.setDate(validade.getDate() + 30);

        campo("validade").value = formatarData(validade);
    }


    function obterLinhas() {

        return [
            ...linhas.querySelectorAll(".linha-trabalho")
        ].map(linha => {

            const descricao =
                linha.querySelector(".desc").value.trim();

            const quantidade = Number(
                linha.querySelector(".qtd").value
            );

            const unidade =
                linha.querySelector(".unidade")?.value.trim() || "un.";

            const preco = Number(
                linha.querySelector(".preco-unit").value
            );

            const custo = Number(
                linha.querySelector(".custo-unit")?.value || 0
            );

            const taxa = Number(
                linha.querySelector(".taxa").value
            );

            const base = quantidade * preco;
            const custoTotal = quantidade * custo;

            return {
                descricao,
                quantidade,
                unidade,
                preco,
                custo,
                custoTotal,
                taxa,
                base,
                iva: base * taxa / 100
            };
        });
    }

    function calcular() {
        const items = obterLinhas();

        const subtotal = items.reduce(
            (soma, item) => soma + item.base,
            0
        );

        const totalIva = items.reduce(
            (soma, item) => soma + item.iva,
            0
        );

        // Custo total dos trabalhos
        const custoTotal = items.reduce(
            (soma, item) => soma + item.custoTotal,
            0
        );

        // Lucro bruto
        const lucroBruto = subtotal - custoTotal;

        // Margem de lucro
        const margemLucro = subtotal > 0
            ? (lucroBruto / subtotal) * 100
            : 0;

        // Totais apresentados ao cliente
        campo("subtotal").textContent = euros(subtotal);
        campo("totalIva").textContent = euros(totalIva);
        campo("total").textContent =
            euros(subtotal + totalIva);

        // Indicadores exclusivamente internos
        campo("custoTotal").textContent = euros(custoTotal);
        campo("lucroBruto").textContent = euros(lucroBruto);
        campo("margemLucro").textContent =
            margemLucro.toFixed(1) + "%";
    }

    function validarLinhas() {
        const items = obterLinhas();

        if (items.length === 0) {
            mostrarMensagem(
                "Adiciona pelo menos um trabalho."
            );
            return false;
        }

        for (const item of items) {

            if (!item.descricao) {
                mostrarMensagem(
                    "Preenche a descrição de todos os trabalhos."
                );
                return false;
            }

            if (
                !Number.isFinite(item.quantidade) ||
                item.quantidade <= 0
            ) {
                mostrarMensagem(
                    "Verifica as quantidades."
                );
                return false;
            }

            if (
                !Number.isFinite(item.preco) ||
                item.preco < 0
            ) {
                mostrarMensagem(
                    "Verifica os preços."
                );
                return false;
            }
        }

        return true;
    }

    // ==========================================
    // ADICIONAR LINHA
    // ==========================================


    function adicionarLinha(
        descricao = "",
        quantidade = 1,
        preco = 0,
        taxa = 23,
        unidade = "un.",
        custo = 0
    ) {

        const linha = document.createElement("div");
        linha.className = "linha-trabalho";

        const descLabel = document.createElement("label");
        descLabel.className = "descricao";
        descLabel.append("Descrição");

        const desc = document.createElement("input");
        desc.className = "desc";
        desc.type = "text";
        desc.required = true;
        desc.placeholder = "Ex.: Instalação de tomadas";
        desc.value = descricao;

        descLabel.append(desc);

        const qtdLabel = document.createElement("label");
        qtdLabel.append("Quantidade");

        const qtd = document.createElement("input");
        qtd.className = "qtd";
        qtd.type = "number";
        qtd.min = "0.01";
        qtd.step = "0.01";
        qtd.required = true;
        qtd.value = quantidade;

        qtdLabel.append(qtd);

        const unidadeLabel = document.createElement("label");
        unidadeLabel.append("Unidade");

        const unidadeInput = document.createElement("input");
        unidadeInput.className = "unidade";
        unidadeInput.type = "text";
        unidadeInput.placeholder = "Ex.: m²";
        unidadeInput.value = unidade;

        unidadeLabel.append(unidadeInput);

        // Custo unitário
        const custoLabel = document.createElement("label");
        custoLabel.append("Custo unit. (€)");

        const custoInput = document.createElement("input");
        custoInput.className = "custo-unit";
        custoInput.type = "number";
        custoInput.min = "0";
        custoInput.step = "0.01";
        custoInput.value = custo;

        custoLabel.append(custoInput);

        const precoLabel = document.createElement("label");
        precoLabel.append("Preço unit. (€)");

        const precoInput = document.createElement("input");
        precoInput.className = "preco-unit";
        precoInput.type = "number";
        precoInput.min = "0";
        precoInput.step = "0.01";
        precoInput.required = true;
        precoInput.value = preco;

        precoLabel.append(precoInput);

        const ivaLabel = document.createElement("label");
        ivaLabel.append("IVA");

        const select = document.createElement("select");
        select.className = "taxa";

        for (const percentagem of [23, 13, 6, 0]) {
            const option = document.createElement("option");

            option.value = percentagem;
            option.textContent = percentagem + "%";
            option.selected =
                percentagem === Number(taxa);

            select.append(option);
        }

        ivaLabel.append(select);

        const remover = document.createElement("button");
        remover.type = "button";
        remover.className = "remover";
        remover.textContent = "×";
        remover.setAttribute(
            "aria-label",
            "Remover linha"
        );

        linha.append(
            descLabel,
            qtdLabel,
            unidadeLabel,
            custoLabel,
            precoLabel,
            ivaLabel,
            remover
        );

        linhas.append(linha);

        calcular();
    }
    // ==========================================
    // DADOS PROFISSIONAIS E RASCUNHO
    // ==========================================

    function dadosProfissional() {
        const anterior = lerJSONLocal(
            CHAVE_PROFISSIONAL,
            {}
        );

        return {
            empresa: campo("empresa").value,
            nifEmpresa: campo("nifEmpresa").value,
            contacto: campo("contacto").value,
            moradaEmpresa: campo("moradaEmpresa").value,
            logotipo: anterior.logotipo || null
        };
    }


    function dadosOrcamento() {

        const historicoAtual = obterHistorico();

        const orcamentoAnterior = historicoAtual.find(
            item => item.id === orcamentoAtualId
        );

        const seguimento = seguimentoAtual ??
            orcamentoAnterior?.seguimento ??
            null;

        return {
            empresa: campo("empresa").value.trim(),
            nif: campo("nifEmpresa").value.trim(),
            contacto: campo("contacto").value.trim(),
            moradaEmpresa: campo("moradaEmpresa").value.trim(),
            clienteId: campo("clienteSelecionado")?.value || null,
            cliente: campo("cliente").value.trim(),
            moradaObra: campo("moradaObra").value.trim(),
            numero: campo("numero").value.trim(),
            data: campo("data").value,
            validade: campo("validade").value,
            notas: campo("notas").value.trim(),
            estado: campo("estadoOrcamento")?.value || "Pendente",
            items: obterLinhas(),

            ...(seguimento ? { seguimento: seguimento } : {})
        };
    }


    // ==========================================
    // GUARDAR PERFIL NO SUPABASE
    // ==========================================

    async function guardarDadosProfissionalNaNuvem(
        dados = dadosProfissional()
    ) {
        exigirNuvem();

        const { error } = await supabaseDados
            .from("orcafacil_perfis")
            .upsert({
                user_id: utilizadorNuvemId,
                dados
            });

        if (error) {
            throw new Error(
                "Erro ao guardar os dados profissionais: " +
                error.message
            );
        }

        return true;
    }

    function guardarDadosProfissional() {
        if (aRestaurarDados) return;

        const dados = dadosProfissional();

        guardarJSONLocal(
            CHAVE_PROFISSIONAL,
            dados
        );

        if (!dadosNuvemCarregados) return;

        clearTimeout(temporizadorPerfil);

        temporizadorPerfil = setTimeout(() => {

            cadeiaGravacaoPerfil =
                cadeiaGravacaoPerfil
                    .then(() =>
                        guardarDadosProfissionalNaNuvem(dados)
                    )
                    .catch(erro => {
                        console.error(erro);
                        mostrarMensagem(erro.message);
                    });

        }, 600);
    }

    // ==========================================
    // GUARDAR RASCUNHO NO SUPABASE
    // ==========================================

    async function guardarRascunhoNaNuvem(
        rascunho = obterRascunhoAtual()
    ) {
        exigirNuvem();
        const { data: sessao } = await supabaseDados.auth.getUser();


        const { error } = await supabaseDados
            .from("orcafacil_rascunhos")
            .upsert({
                user_id: utilizadorNuvemId,
                dados: rascunho
            });

        if (error) {
            throw new Error(
                "Erro ao guardar o rascunho: " +
                error.message
            );
        }

        return true;
    }

    function obterRascunhoAtual() {
        return {
            ...dadosOrcamento(),
            id: orcamentoAtualId
        };
    }

    function guardarRascunho() {
        if (aRestaurarDados) return;

        const rascunho = obterRascunhoAtual();

        guardarJSONLocal(
            CHAVE_RASCUNHO,
            rascunho
        );

        if (!dadosNuvemCarregados) return;

        clearTimeout(temporizadorRascunho);

        temporizadorRascunho = setTimeout(() => {

            cadeiaGravacaoRascunho =
                cadeiaGravacaoRascunho
                    .then(() =>
                        guardarRascunhoNaNuvem(rascunho)
                    )
                    .catch(erro => {
                        console.error(erro);
                        mostrarMensagem(erro.message);
                    });

        }, 700);
    }

    async function sincronizarGravacoesPendentes() {

        clearTimeout(temporizadorPerfil);
        clearTimeout(temporizadorRascunho);

        if (!dadosNuvemCarregados) {
            return;
        }

        // Preparar a gravação final do perfil,
        // respeitando as gravações anteriores.
        const gravarPerfil = cadeiaGravacaoPerfil.then(
            () => guardarDadosProfissionalNaNuvem()
        );

        cadeiaGravacaoPerfil = gravarPerfil.catch(erro => {
            console.error("Erro ao sincronizar perfil:", erro);
            mostrarMensagem(erro.message);
        });

        // Preparar a gravação final do rascunho,
        // respeitando as gravações anteriores.
        const gravarRascunho = cadeiaGravacaoRascunho.then(
            () => guardarRascunhoNaNuvem()
        );

        cadeiaGravacaoRascunho = gravarRascunho.catch(erro => {
            console.error("Erro ao sincronizar rascunho:", erro);
            mostrarMensagem(erro.message);
        });

        // Esperar pelas duas gravações finais.
        await Promise.all([
            gravarPerfil,
            gravarRascunho
        ]);

        console.log(
            "Perfil e rascunho sincronizados com sucesso."
        );
    }

    // ==========================================
    // NUMERAÇÃO AUTOMÁTICA NA NUVEM
    // ==========================================

    async function gerarNumeroOrcamento() {
        exigirNuvem();

        const ano = new Date().getFullYear();

        const { data, error } = await supabaseDados.rpc(
            "orcafacil_proximo_numero",
            { p_ano: ano }
        );

        if (error) {
            throw new Error(
                "Não foi possível gerar o número do orçamento: " +
                error.message
            );
        }

        const numeroSequencial = Number(data);

        if (
            !Number.isInteger(numeroSequencial) ||
            numeroSequencial < 1
        ) {
            throw new Error(
                "O Supabase devolveu um número de orçamento inválido."
            );
        }

        const contadores = lerJSONLocal(
            CHAVE_CONTADOR,
            {}
        );

        contadores[ano] = Math.max(
            Number(contadores[ano] || 0),
            numeroSequencial
        );

        guardarJSONLocal(
            CHAVE_CONTADOR,
            contadores
        );

        return "ORC-" + ano + "-" +
            String(numeroSequencial).padStart(4, "0");
    }

    // ==========================================
    // HISTÓRICO NA NUVEM
    // ==========================================

    function obterHistorico() {
        const historico = lerJSONLocal(
            CHAVE_HISTORICO,
            []
        );

        return Array.isArray(historico)
            ? historico
            : [];
    }

    function guardarHistoricoLocal(historico) {
        return guardarJSONLocal(
            CHAVE_HISTORICO,
            historico
        );
    }


    function atualizarPainelRentabilidade() {
        const historico = obterHistorico();

        const periodo = Number(
            document.getElementById("rentPeriodo")?.value || 0
        );

        const hoje = new Date();

        const inicioPeriodo = new Date(
            hoje.getFullYear(),
            hoje.getMonth() - periodo + 1,
            1
        );

        const historicoPeriodo = historico.filter(orcamento => {
            if (periodo === 0) return true;

            const data = new Date(
                String(orcamento.data || "") + "T12:00:00"
            );

            return !isNaN(data.getTime()) && data >= inicioPeriodo;
        });

        const aceites = historicoPeriodo.filter(
            o => o.estado === "Aceite"
        );

        const pendentes = historicoPeriodo.filter(
            o => o.estado === "Pendente" ||
                o.estado === "Enviado ao cliente"
        );

        const recusados = historicoPeriodo.filter(
            o => o.estado === "Recusado"
        );

        let vendas = 0;
        let custos = 0;

        const trabalhos = [];
        const evolucaoMensal = {};

        aceites.forEach(orcamento => {
            (orcamento.items || []).forEach(item => {
                const quantidade = Number(item.quantidade || 0);
                const preco = Number(item.preco || 0);
                const custo = Number(item.custo || 0);

                const vendaTotal = quantidade * preco;
                const custoTotal = quantidade * custo;

                vendas += vendaTotal;
                custos += custoTotal;

                trabalhos.push({
                    descricao: item.descricao || "Trabalho sem descrição",
                    venda: vendaTotal,
                    custo: custoTotal,
                    lucro: vendaTotal - custoTotal
                });
            });

            const dataOrcamento = String(orcamento.data || "");

            if (/^\d{4}-\d{2}-\d{2}$/.test(dataOrcamento)) {
                const mes = dataOrcamento.substring(0, 7);

                if (!evolucaoMensal[mes]) {
                    evolucaoMensal[mes] = {
                        vendas: 0,
                        custos: 0
                    };
                }

                (orcamento.items || []).forEach(item => {
                    const quantidade = Number(item.quantidade || 0);
                    const preco = Number(item.preco || 0);
                    const custo = Number(item.custo || 0);

                    evolucaoMensal[mes].vendas += quantidade * preco;
                    evolucaoMensal[mes].custos += quantidade * custo;
                });
            }
        });

        const lucro = vendas - custos;

        const margem = vendas > 0
            ? (lucro / vendas) * 100
            : 0;

        const decididos = aceites.length + recusados.length;

        const aprovacao = decididos > 0
            ? (aceites.length / decididos) * 100
            : 0;

        const euros = valor =>
            valor.toLocaleString("pt-PT", {
                style: "currency",
                currency: "EUR"
            });

        const atualizar = (id, valor) => {
            const elemento = document.getElementById(id);
            if (elemento) elemento.textContent = valor;
        };

        atualizar("rentVendas", euros(vendas));
        atualizar("rentCustos", euros(custos));
        atualizar("rentLucro", euros(lucro));
        atualizar("rentMargem", margem.toFixed(1) + "%");
        atualizar("rentAprovacao", aprovacao.toFixed(1) + "%");

        atualizar("rentPendentes", pendentes.length);
        atualizar("rentAceites", aceites.length);
        atualizar("rentRecusados", recusados.length);

        // Evolução mensal
        const elementoMensal = document.getElementById("rentEvolucaoMensal");

        if (elementoMensal) {
            const meses = Object.keys(evolucaoMensal).sort();

            if (meses.length === 0) {
                elementoMensal.innerHTML =
                    "<p>Ainda não existem dados mensais para apresentar.</p>";
            } else {
                elementoMensal.innerHTML = meses.map(mes => {
                    const valores = evolucaoMensal[mes];
                    const lucroMensal = valores.vendas - valores.custos;

                    const data = new Date(mes + "-01T12:00:00");

                    const nomeMes = data.toLocaleDateString("pt-PT", {
                        month: "long",
                        year: "numeric"
                    });

                    return `
                    <div class="linha-rentabilidade">
                        <strong>${nomeMes}</strong>
                        <span>Vendas: ${euros(valores.vendas)}</span>
                        <span>Custos: ${euros(valores.custos)}</span>
                        <span>Lucro: ${euros(lucroMensal)}</span>
                    </div>
                `;
                }).join("");
            }
        }


        // Gráfico mensal adaptável
        const grafico = document.getElementById("rentGraficoMensal");

        if (grafico) {
            const mesesGrafico = Object.keys(evolucaoMensal).sort();

            if (mesesGrafico.length === 0) {
                grafico.innerHTML = `
                <p style="text-align:center; color:#777; padding:35px 10px;">
                    Ainda não existem dados para apresentar.
                </p>
            `;
            } else if (mesesGrafico.length === 1) {

                // APENAS UM MÊS: apresentar barras
                const valores = evolucaoMensal[mesesGrafico[0]];

                const dados = [
                    { nome: "Vendas", valor: valores.vendas, cor: "#3478d4" },
                    { nome: "Custos", valor: valores.custos, cor: "#e5a13b" },
                    {
                        nome: "Lucro",
                        valor: valores.vendas - valores.custos,
                        cor: "#239b70"
                    }
                ];

                const largura = 600;
                const altura = 310;
                const topo = 30;
                const base = 235;

                const minimo = Math.min(0, ...dados.map(d => d.valor));
                const maximo = Math.max(0, ...dados.map(d => d.valor));

                const intervalo = Math.max(1, maximo - minimo);
                const margem = intervalo * 0.12;

                const escalaMin = minimo - margem;
                const escalaMax = maximo + margem;

                const escalaY = valor =>
                    topo + ((escalaMax - valor) /
                        (escalaMax - escalaMin)) * (base - topo);

                const zeroY = escalaY(0);

                let elementos = "";

                // Grelha e valores do eixo
                for (let i = 0; i <= 4; i++) {
                    const valor = escalaMin +
                        (escalaMax - escalaMin) * (i / 4);

                    const y = escalaY(valor);

                    elementos += `
                    <line x1="75" y1="${y}" x2="575" y2="${y}"
                        stroke="#e9edf2"
                        stroke-dasharray="4 5"/>

                    <text x="65" y="${y + 4}"
                        text-anchor="end"
                        font-size="11"
                        fill="#7b8491">
                        ${new Intl.NumberFormat("pt-PT", {
                        notation: "compact",
                        maximumFractionDigits: 1
                    }).format(valor)} €
                    </text>
                `;
                }

                // Três barras
                const centros = [200, 325, 450];
                const larguraBarra = 62;

                dados.forEach((dado, indice) => {
                    const yValor = escalaY(dado.valor);
                    const y = Math.min(zeroY, yValor);
                    const alturaBarra = Math.max(1, Math.abs(zeroY - yValor));

                    const x = centros[indice] - larguraBarra / 2;

                    const etiquetaY = dado.valor >= 0
                        ? y - 10
                        : y + alturaBarra + 17;

                    elementos += `
                    <rect
                        x="${x}"
                        y="${y}"
                        width="${larguraBarra}"
                        height="${alturaBarra}"
                        rx="7"
                        fill="${dado.cor}"
                    />

                    <text
                        x="${centros[indice]}"
                        y="${etiquetaY}"
                        text-anchor="middle"
                        font-size="12"
                        font-weight="600"
                        fill="#465160"
                    >${dado.valor.toLocaleString("pt-PT", {
                        maximumFractionDigits: 0
                    })} €</text>

                    <text
                        x="${centros[indice]}"
                        y="275"
                        text-anchor="middle"
                        font-size="13"
                        fill="#596273"
                    >${dado.nome}</text>
                `;
                });

                const data = new Date(mesesGrafico[0] + "-01T12:00:00");

                const nomeMes = data.toLocaleDateString("pt-PT", {
                    month: "long",
                    year: "numeric"
                });

                grafico.innerHTML = `
                <div style="width:100%; overflow-x:auto;">
                    <svg
                        viewBox="0 0 ${largura} ${altura}"
                        style="width:100%; min-width:320px; height:auto; display:block;"
                        role="img"
                        aria-label="Vendas, custos e lucro de ${nomeMes}"
                    >
                        ${elementos}
                    </svg>
                </div>

                <p style="text-align:center; color:#7b8491; font-size:12px; margin-top:4px;">
                    ${nomeMes}
                </p>
            `;

            } else {

                // DOIS OU MAIS MESES: apresentar linhas
                const largura = 760;
                const altura = 320;

                const margemEsquerda = 75;
                const margemDireita = 25;
                const margemTopo = 25;
                const margemBase = 55;

                const areaLargura =
                    largura - margemEsquerda - margemDireita;

                const areaAltura =
                    altura - margemTopo - margemBase;

                const dados = mesesGrafico.map(mes => ({
                    mes,
                    vendas: evolucaoMensal[mes].vendas,
                    custos: evolucaoMensal[mes].custos,
                    lucro: evolucaoMensal[mes].vendas -
                        evolucaoMensal[mes].custos
                }));

                const todosValores = dados.flatMap(item => [
                    item.vendas,
                    item.custos,
                    item.lucro
                ]);

                let minimo = Math.min(0, ...todosValores);
                let maximo = Math.max(0, ...todosValores);

                if (minimo === maximo) maximo = 100;

                const intervalo = maximo - minimo;
                const margemEscala = intervalo * 0.08;

                minimo -= margemEscala;
                maximo += margemEscala;

                const escalaY = valor =>
                    margemTopo +
                    ((maximo - valor) / (maximo - minimo)) * areaAltura;

                const escalaX = indice =>
                    mesesGrafico.length === 1
                        ? margemEsquerda + areaLargura / 2
                        : margemEsquerda +
                        (indice / (mesesGrafico.length - 1)) * areaLargura;

                const formatarEixo = valor =>
                    new Intl.NumberFormat("pt-PT", {
                        notation: "compact",
                        maximumFractionDigits: 1
                    }).format(valor) + " €";

                let grelha = "";

                for (let i = 0; i <= 4; i++) {
                    const valor = minimo + (maximo - minimo) * (i / 4);
                    const y = escalaY(valor);

                    grelha += `
                    <line
                        x1="${margemEsquerda}"
                        y1="${y}"
                        x2="${largura - margemDireita}"
                        y2="${y}"
                        stroke="${Math.abs(valor) < 0.0001 ? "#aeb8c5" : "#e9edf2"}"
                        stroke-width="${Math.abs(valor) < 0.0001 ? 1.5 : 1}"
                        ${Math.abs(valor) < 0.0001 ? "" : 'stroke-dasharray="4 5"'}
                    />

                    <text
                        x="${margemEsquerda - 12}"
                        y="${y + 4}"
                        text-anchor="end"
                        font-size="11"
                        fill="#7b8491"
                    >${formatarEixo(valor)}</text>
                `;
                }

                let etiquetas = "";

                const intervaloEtiquetas = Math.max(
                    1,
                    Math.ceil(mesesGrafico.length / 8)
                );

                dados.forEach((item, indice) => {
                    if (
                        indice % intervaloEtiquetas !== 0 &&
                        indice !== dados.length - 1
                    ) return;

                    const data = new Date(item.mes + "-01T12:00:00");

                    const nomeMes = data.toLocaleDateString("pt-PT", {
                        month: "short",
                        year: "2-digit"
                    });

                    etiquetas += `
                    <text
                        x="${escalaX(indice)}"
                        y="${altura - 20}"
                        text-anchor="middle"
                        font-size="11"
                        fill="#7b8491"
                    >${nomeMes}</text>
                `;
                });

                const series = [
                    { chave: "vendas", nome: "Vendas", cor: "#3478d4" },
                    { chave: "custos", nome: "Custos", cor: "#e5a13b" },
                    { chave: "lucro", nome: "Lucro", cor: "#239b70" }
                ];

                let linhasSVG = "";

                series.forEach(serie => {
                    const pontos = dados.map((item, indice) => ({
                        x: escalaX(indice),
                        y: escalaY(item[serie.chave]),
                        valor: item[serie.chave],
                        mes: item.mes
                    }));

                    const caminho = pontos.map((ponto, indice) =>
                        `${indice === 0 ? "M" : "L"} ${ponto.x} ${ponto.y}`
                    ).join(" ");

                    linhasSVG += `
                    <path
                        d="${caminho}"
                        fill="none"
                        stroke="${serie.cor}"
                        stroke-width="3"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                    />
                `;

                    pontos.forEach(ponto => {
                        const data = new Date(ponto.mes + "-01T12:00:00");

                        const nomeMes = data.toLocaleDateString("pt-PT", {
                            month: "long",
                            year: "numeric"
                        });

                        linhasSVG += `
                        <circle
                            cx="${ponto.x}"
                            cy="${ponto.y}"
                            r="4"
                            fill="${serie.cor}"
                            stroke="#ffffff"
                            stroke-width="2"
                        >
                            <title>
                                ${serie.nome} — ${nomeMes}: ${ponto.valor.toLocaleString("pt-PT")} €
                            </title>
                        </circle>
                    `;
                    });
                });

                grafico.innerHTML = `
                <div style="width:100%; overflow-x:auto;">
                    <svg
                        viewBox="0 0 ${largura} ${altura}"
                        style="width:100%; min-width:420px; height:auto; display:block;"
                        role="img"
                        aria-label="Evolução mensal de vendas, custos e lucro"
                    >
                        ${grelha}
                        ${linhasSVG}
                        ${etiquetas}
                    </svg>
                </div>

                <div style="
                    display:flex;
                    justify-content:center;
                    flex-wrap:wrap;
                    gap:24px;
                    margin-top:12px;
                    font-size:13px;
                    color:#596273;
                ">
                    <span style="display:flex; align-items:center; gap:7px;">
                        <span style="width:20px; height:3px; background:#3478d4; border-radius:3px;"></span>
                        Vendas
                    </span>
                    <span style="display:flex; align-items:center; gap:7px;">
                        <span style="width:20px; height:3px; background:#e5a13b; border-radius:3px;"></span>
                        Custos
                    </span>
                    <span style="display:flex; align-items:center; gap:7px;">
                        <span style="width:20px; height:3px; background:#239b70; border-radius:3px;"></span>
                        Lucro
                    </span>
                </div>
            `;
            }
        }


        // Trabalhos mais rentáveis
        trabalhos.sort((a, b) => b.lucro - a.lucro);

        const lista = document.getElementById("rentMaisRentaveis");

        if (lista) {
            if (trabalhos.length === 0) {
                lista.innerHTML =
                    "<p>Ainda não existem trabalhos aceites.</p>";
            } else {
                lista.innerHTML = trabalhos.slice(0, 5).map(item => `
                <div class="linha-rentabilidade">
                    <strong>${item.descricao.replace(/[&<>"']/g, caracter => ({
                    "&": "&amp;",
                    "<": "&lt;",
                    ">": "&gt;",
                    '"': "&quot;",
                    "'": "&#39;"
                })[caracter])}</strong>
                    <span>Lucro: ${euros(item.lucro)}</span>
                </div>
            `).join("");
            }
        }

        atualizarRentabilidadeObras();
    }

    async function atualizarRentabilidadeObras() {
        const painel = document.getElementById("painelRentabilidade");
        if (!painel || !supabaseDados) return;

        // Remover o resumo anterior, caso já exista
        const anterior = document.getElementById("rentabilidadeObrasDashboard");
        if (anterior) anterior.remove();

        const periodo = Number(
            document.getElementById("rentPeriodo")?.value || 0
        );

        const hoje = new Date();
        const inicioPeriodo = new Date(
            hoje.getFullYear(),
            hoje.getMonth() - periodo + 1,
            1
        );

        // Consultar as obras
        const { data: obras, error: erroObras } = await supabaseDados
            .from("orcafacil_obras")
            .select(`
            id,
            estado_obra,
            dados_origem,
            dados_atualizados,
            dados_estimados_inicio,
            created_at
        `)
            .order("created_at", { ascending: false });

        if (erroObras) {
            console.error("Erro ao consultar obras:", erroObras);
            return;
        }

        // Aplicar o filtro de período
        const obrasPeriodo = (obras || []).filter(obra => {
            if (periodo === 0) return true;

            const data = new Date(obra.created_at);
            return !isNaN(data.getTime()) && data >= inicioPeriodo;
        });

        const secao = document.createElement("section");
        secao.id = "rentabilidadeObrasDashboard";

        const titulo = document.createElement("h3");
        titulo.textContent = "Rentabilidade das obras";

        const descricao = document.createElement("p");
        descricao.textContent =
            "Análise financeira das obras criadas no período selecionado.";

        secao.append(titulo, descricao);

        if (obrasPeriodo.length === 0) {
            const mensagem = document.createElement("p");
            mensagem.textContent =
                "Não existem obras neste período.";

            secao.appendChild(mensagem);
            painel.appendChild(secao);
            return;
        }

        const euros = valor =>
            Number(valor || 0).toLocaleString("pt-PT", {
                style: "currency",
                currency: "EUR"
            });

        const somarVendas = items =>
            (Array.isArray(items) ? items : []).reduce((total, item) => {
                const venda = Number(
                    item.base ??
                    (Number(item.quantidade || 0) *
                        Number(item.preco || 0))
                );

                return total + venda;
            }, 0);

        const somarCustos = items =>
            (Array.isArray(items) ? items : []).reduce((total, item) => {
                const custo = Number(
                    item.custoTotal ??
                    (Number(item.quantidade || 0) *
                        Number(item.custo || 0))
                );

                return total + custo;
            }, 0);

        // Consultar custos reais e trabalhos adicionais
        const idsObras = obrasPeriodo.map(obra => obra.id);

        const [
            resultadoCustos,
            resultadoAdicionais
        ] = await Promise.all([
            supabaseDados
                .from("orcafacil_obras_custos")
                .select("obra_id, valor_total")
                .in("obra_id", idsObras),

            supabaseDados
                .from("orcafacil_obras_adicionais")
                .select("obra_id, dados")
                .in("obra_id", idsObras)
        ]);

        if (resultadoCustos.error || resultadoAdicionais.error) {
            console.error(
                "Erro ao consultar dados financeiros das obras:",
                resultadoCustos.error || resultadoAdicionais.error
            );

            const mensagem = document.createElement("p");
            mensagem.textContent =
                "Não foi possível carregar todos os dados financeiros das obras.";

            secao.appendChild(mensagem);
            painel.appendChild(secao);
            return;
        }

        const custosPorObra = {};
        const adicionaisPorObra = {};

        (resultadoCustos.data || []).forEach(custo => {
            if (!custosPorObra[custo.obra_id]) {
                custosPorObra[custo.obra_id] = {
                    total: 0,
                    quantidade: 0
                };
            }

            custosPorObra[custo.obra_id].total +=
                Number(custo.valor_total || 0);

            custosPorObra[custo.obra_id].quantidade++;
        });

        (resultadoAdicionais.data || []).forEach(registo => {
            if (!adicionaisPorObra[registo.obra_id]) {
                adicionaisPorObra[registo.obra_id] = [];
            }

            adicionaisPorObra[registo.obra_id].push(
                registo.dados || {}
            );
        });

        let vendaInicial = 0;
        let custosIniciais = 0;

        let vendaAtual = 0;
        let custosAtuais = 0;

        let custosReais = 0;
        let vendaComCustosReais = 0;
        let obrasComCustosReais = 0;

        obrasPeriodo.forEach(obra => {
            const dadosOrigem = obra.dados_origem || {};

            const dadosVenda =
                obra.dados_atualizados || dadosOrigem;

            const dadosEstimados =
                obra.dados_estimados_inicio || dadosVenda;

            const trabalhosIniciais =
                Array.isArray(dadosEstimados.items)
                    ? dadosEstimados.items
                    : [];

            const trabalhosAtuais =
                Array.isArray(dadosVenda.items)
                    ? dadosVenda.items
                    : [];

            const adicionais =
                adicionaisPorObra[obra.id] || [];

            // Rentabilidade inicial
            vendaInicial += somarVendas(trabalhosIniciais);
            custosIniciais += somarCustos(trabalhosIniciais);

            // Rentabilidade atual
            const vendaAdicional = somarVendas(adicionais);
            const custoAdicional = somarCustos(adicionais);

            vendaAtual +=
                somarVendas(trabalhosAtuais) + vendaAdicional;

            custosAtuais +=
                somarCustos(trabalhosAtuais) + custoAdicional;

            // Rentabilidade real
            const custosObra = custosPorObra[obra.id];

            if (custosObra && custosObra.quantidade > 0) {
                custosReais += custosObra.total;

                vendaComCustosReais +=
                    somarVendas(trabalhosAtuais) + vendaAdicional;

                obrasComCustosReais++;
            }
        });

        const lucroInicial = vendaInicial - custosIniciais;
        const lucroAtual = vendaAtual - custosAtuais;

        const lucroReal =
            vendaComCustosReais - custosReais;

        const margem = (lucro, venda) =>
            venda > 0 ? (lucro / venda) * 100 : 0;

        // Construir os indicadores
        const criarGrupo = (nome, valores) => {
            const grupo = document.createElement("div");
            grupo.className = "linha-rentabilidade";

            const subtitulo = document.createElement("h4");
            subtitulo.textContent = nome;
            grupo.appendChild(subtitulo);

            valores.forEach(([rotulo, valor]) => {
                const linha = document.createElement("p");
                linha.textContent = rotulo + ": " + valor;
                grupo.appendChild(linha);
            });

            secao.appendChild(grupo);
        };

        criarGrupo("1. Rentabilidade inicial", [
            ["Valor de venda inicial", euros(vendaInicial)],
            ["Custos previstos iniciais", euros(custosIniciais)],
            ["Lucro previsto inicial", euros(lucroInicial)],
            [
                "Margem inicial",
                margem(lucroInicial, vendaInicial)
                    .toFixed(2).replace(".", ",") + "%"
            ]
        ]);

        criarGrupo("2. Rentabilidade atual", [
            ["Valor de venda atual", euros(vendaAtual)],
            ["Custos previstos atuais", euros(custosAtuais)],
            ["Lucro previsto atual", euros(lucroAtual)],
            [
                "Margem atual",
                margem(lucroAtual, vendaAtual)
                    .toFixed(2).replace(".", ",") + "%"
            ]
        ]);

        if (obrasComCustosReais > 0) {
            criarGrupo("3. Rentabilidade real acumulada", [
                ["Obras com despesas registadas", obrasComCustosReais],
                ["Valor de venda dessas obras", euros(vendaComCustosReais)],
                ["Custos reais registados", euros(custosReais)],
                ["Lucro real acumulado", euros(lucroReal)],
                [
                    "Margem real acumulada",
                    margem(lucroReal, vendaComCustosReais)
                        .toFixed(2).replace(".", ",") + "%"
                ]
            ]);
        } else {
            criarGrupo("3. Rentabilidade real acumulada", [
                ["Custos reais", "Ainda não existem despesas registadas."],
                ["Lucro real", "Por calcular"]
            ]);
        }

        const nota = document.createElement("p");
        nota.textContent =
            "A rentabilidade real é provisória enquanto existirem despesas por registar. " +
            "Só são consideradas nesta secção as obras com pelo menos um custo real registado.";

        secao.appendChild(nota);
        painel.appendChild(secao);
    }


    const filtroRentPeriodo = document.getElementById("rentPeriodo");

    if (filtroRentPeriodo) {
        filtroRentPeriodo.addEventListener("change", () => {
            atualizarPainelRentabilidade();
        });
    }

    async function guardarNoHistorico() {
        exigirNuvem();

        const dados = dadosOrcamento();

        const { data, error } = await supabaseDados
            .rpc("orcafacil_guardar_orcamento", {
                p_id: orcamentoAtualId || null,
                p_dados: dados
            })
            .single();

        if (error) {
            console.error("Erro ao guardar orçamento na nuvem:", error);
            mostrarMensagem(
                "Não foi possível guardar o orçamento na nuvem: " +
                error.message
            );
            return false;
        }

        const guardado = {
            ...(data.dados || dados),
            id: data.id,
            numero: data.numero
        };

        campo("numero").value = data.numero;

        const historico = obterHistorico();

        const indice = historico.findIndex(
            item => item.id === data.id
        );

        if (indice >= 0) {
            historico[indice] = guardado;
        } else {
            historico.push(guardado);
        }

        guardarHistoricoLocal(historico);
        orcamentoAtualId = data.id;

        // Sincronizar automaticamente a obra, se já existir.
        const { data: sincronizacao, error: erroSincronizacao } =
            await supabaseDados.rpc(
                "orcafacil_sincronizar_obra",
                {
                    p_orcamento_id: data.id,
                    p_dados: data.dados || dados
                }
            );

        if (erroSincronizacao) {
            console.error(
                "Erro ao sincronizar obra:",
                erroSincronizacao
            );

            mostrarMensagem(
                "Orçamento guardado, mas não foi possível atualizar a obra."
            );
        } else if (sincronizacao === true) {
            console.log("Obra sincronizada automaticamente.");
        }

        return true;
    }

    async function eliminarOrcamentoDaNuvem(orcamento) {
        exigirNuvem();

        const { error } = await supabaseDados
            .from("orcafacil_orcamentos")
            .delete()
            .eq("user_id", utilizadorNuvemId)
            .eq("numero", orcamento.numero);
        if (error) {
            throw new Error(
                "Não foi possível eliminar o orçamento: " +
                error.message
            );
        }
    }
    // ==========================================
    // RESTAURAR ORÇAMENTO NO FORMULÁRIO
    // ==========================================

    function preencherFormulario(orcamento) {
        aRestaurarDados = true;

        campo("empresa").value = orcamento.empresa || "";
        campo("nifEmpresa").value =
            orcamento.nif || orcamento.nifEmpresa || "";
        campo("contacto").value = orcamento.contacto || "";
        campo("moradaEmpresa").value =
            orcamento.moradaEmpresa || "";

        campo("cliente").value = orcamento.cliente || "";
        campo("moradaObra").value = orcamento.moradaObra || "";
        campo("cliente").value = orcamento.cliente || "";
        campo("moradaObra").value = orcamento.moradaObra || "";

        // Restaurar o cliente associado ao orçamento.
        const seletorCliente = campo("clienteSelecionado");

        if (seletorCliente) {
            const clientes = lerJSONLocal(CHAVE_CLIENTES, []);

            let clienteId = orcamento.clienteId || "";

            // Compatibilidade com orçamentos antigos sem clienteId.
            if (!clienteId && orcamento.cliente) {
                const correspondencias = clientes.filter(c =>
                    String(c.nome || "").trim().toLowerCase() ===
                    String(orcamento.cliente).trim().toLowerCase()
                );

                if (correspondencias.length === 1) {
                    clienteId = correspondencias[0].id;
                }
            }

            seletorCliente.value = String(clienteId);

            if (seletorCliente.value !== String(clienteId)) {
                seletorCliente.value = "";
            }
        }

        campo("numero").value = orcamento.numero || "";
        campo("numero").value = orcamento.numero || "";
        campo("data").value = orcamento.data || "";
        campo("validade").value = orcamento.validade || "";
        campo("notas").value = orcamento.notas || "";
        campo("estadoOrcamento").value =
            orcamento.estado || "Pendente"
        linhas.innerHTML = "";

        if (
            Array.isArray(orcamento.items) &&
            orcamento.items.length > 0
        ) {
            orcamento.items.forEach(item => {
                adicionarLinha(
                    item.descricao || "",
                    item.quantidade ?? 1,
                    item.preco ?? 0,
                    Number(item.taxa ?? 23),
                    item.unidade || "un.",
                    item.custo ?? 0
                );
            });
        } else {
            adicionarLinha();
        }

        orcamentoAtualId = orcamento.id || null;

        calcular();

        aRestaurarDados = false;
    }

    // ==========================================
    // MOSTRAR HISTÓRICO
    // ==========================================

    async function mostrarObras() {
        const lista = document.getElementById("listaObras");

        if (!lista) return;

        lista.replaceChildren();

        const { data, error } = await supabaseDados
            .from("orcafacil_obras")
            .select("id, orcamento_id, numero_orcamento, estado_obra, dados_origem, created_at")
            .order("created_at", { ascending: false });

        if (error) {
            console.error("Erro ao carregar obras:", error);
            lista.textContent = "Não foi possível carregar as obras.";
            return;
        }

        if (!data || data.length === 0) {
            lista.textContent = "Ainda não existem obras. Aceite um orçamento e utilize o botão «Criar obra».";
            return;
        }

        data.forEach(obra => {
            const dados = obra.dados_origem || {};

            const cartao = document.createElement("article");
            cartao.className = "cartao-obra";

            const titulo = document.createElement("h3");
            titulo.textContent =
                "Obra — Orçamento " + (obra.numero_orcamento || "Sem número");

            const cliente = document.createElement("p");
            cliente.textContent = "Cliente: " + (dados.cliente || "Não indicado");

            const morada = document.createElement("p");
            morada.textContent = "Local da obra: " + (dados.moradaObra || "Não indicada");

            const estado = document.createElement("p");
            estado.textContent = "Estado da obra: " + obra.estado_obra;

            const trabalhos = document.createElement("p");
            trabalhos.textContent =
                "Número de trabalhos: " +
                (Array.isArray(dados.items) ? dados.items.length : 0);

            const verFicha = document.createElement("button");
            verFicha.type = "button";
            verFicha.className = "secundario";
            verFicha.textContent = "Ver ficha";
            verFicha.dataset.acao = "ver-ficha";
            verFicha.dataset.id = obra.id;

            verFicha.addEventListener("click", () => {
                abrirFichaObra(obra);
            });

            // Criar botão de início apenas para obras planeadas
            const iniciar = document.createElement("button");
            iniciar.type = "button";
            iniciar.className = "primario";
            iniciar.textContent = "Iniciar obra";

            if (obra.estado_obra === "Planeada") {
                iniciar.addEventListener("click", async () => {
                    const confirmar = confirm(
                        "Pretende iniciar esta obra? Os custos estimados atuais serão guardados como referência inicial."
                    );

                    if (!confirmar) return;

                    iniciar.disabled = true;

                    try {
                        const { data, error } = await supabaseDados.rpc(
                            "orcafacil_iniciar_obra",
                            { p_obra_id: obra.id }
                        );

                        if (error) throw error;

                        if (!data || !data.id) {
                            throw new Error(
                                "Não foi possível confirmar o início da obra."
                            );
                        }

                        mostrarMensagem("Obra iniciada com sucesso!");
                        await mostrarObras();

                    } catch (erro) {
                        console.error("Erro ao iniciar obra:", erro);

                        mostrarMensagem(
                            "Não foi possível iniciar a obra: " + erro.message
                        );

                        iniciar.disabled = false;
                    }
                });
            } else {
                iniciar.hidden = true;
            }

            // Os dois botões ficam lado a lado
            const botoes = document.createElement("div");
            botoes.className = "botoes-obra";

            botoes.append(verFicha, iniciar);

            cartao.append(
                titulo,
                cliente,
                morada,
                estado,
                trabalhos,
                botoes
            );

            lista.appendChild(cartao);
        });
    }


    async function mostrarListaPlaneamentoObras() {
        const lista = document.getElementById("listaPlaneamentoObras");
        const detalhe = document.getElementById("detalhePlaneamentoObra");

        if (!lista) return;

        lista.replaceChildren();

        if (detalhe) {
            detalhe.replaceChildren();
            detalhe.hidden = true;
        }

        const { data, error } = await supabaseDados
            .from("orcafacil_obras")
            .select("id, numero_orcamento, estado_obra, dados_origem, created_at")
            .order("created_at", { ascending: false });

        if (error) {
            console.error("Erro ao carregar obras para planeamento:", error);
            lista.textContent = "Não foi possível carregar as obras.";
            return;
        }

        if (!data || data.length === 0) {
            lista.textContent = "Ainda não existem obras para planear.";
            return;
        }

        const titulo = document.createElement("h3");
        titulo.textContent = "Seleciona uma obra";
        lista.appendChild(titulo);

        data.forEach(obra => {
            const dados = obra.dados_origem || {};

            const cartao = document.createElement("article");
            cartao.className = "cartao-obra";

            const nome = document.createElement("h3");
            nome.textContent =
                "Obra — Orçamento " + (obra.numero_orcamento || "Sem número");

            const cliente = document.createElement("p");
            cliente.textContent =
                "Cliente: " + (dados.cliente || "Não indicado");

            const morada = document.createElement("p");
            morada.textContent =
                "Local da obra: " + (dados.moradaObra || "Não indicada");

            const estado = document.createElement("p");
            estado.textContent =
                "Estado: " + (obra.estado_obra || "Não indicado");

            const botao = document.createElement("button");
            botao.type = "button";
            botao.className = "primario";
            botao.textContent = "Planear esta obra";

            botao.addEventListener("click", () => {
                mostrarTarefasPlaneamento(obra);
            });

            cartao.append(nome, cliente, morada, estado, botao);
            lista.appendChild(cartao);
        });
    }

    function mostrarCalendarioMensalObras(tarefas, detalhe, obra) {
        let mesAtual = new Date();
        mesAtual.setDate(1);

        const calendario = document.createElement("section");
        calendario.id = "calendarioMensalObras";
        calendario.className = "calendario-mensal-obras";

        function formatarData(data) {
            const ano = data.getFullYear();
            const mes = String(data.getMonth() + 1).padStart(2, "0");
            const dia = String(data.getDate()).padStart(2, "0");

            return `${ano}-${mes}-${dia}`;
        }

        function desenharCalendario() {
            calendario.replaceChildren();

            const ano = mesAtual.getFullYear();
            const mes = mesAtual.getMonth();

            const cabecalho = document.createElement("div");
            cabecalho.className = "cabecalho-calendario";

            const titulo = document.createElement("h3");
            titulo.textContent = mesAtual.toLocaleDateString("pt-PT", {
                month: "long",
                year: "numeric"
            });

            const navegacao = document.createElement("div");
            navegacao.className = "navegacao-calendario";

            const anterior = document.createElement("button");
            anterior.type = "button";
            anterior.className = "secundario";
            anterior.textContent = "← Anterior";

            anterior.addEventListener("click", () => {
                mesAtual.setMonth(mesAtual.getMonth() - 1);
                desenharCalendario();
            });

            const seguinte = document.createElement("button");
            seguinte.type = "button";
            seguinte.className = "secundario";
            seguinte.textContent = "Seguinte →";

            seguinte.addEventListener("click", () => {
                mesAtual.setMonth(mesAtual.getMonth() + 1);
                desenharCalendario();
            });

            navegacao.append(anterior, seguinte);
            cabecalho.append(titulo, navegacao);

            const grelha = document.createElement("div");
            grelha.className = "grelha-calendario";

            const diasSemana = [
                "Segunda", "Terça", "Quarta", "Quinta",
                "Sexta", "Sábado", "Domingo"
            ];

            diasSemana.forEach(dia => {
                const elemento = document.createElement("div");
                elemento.className = "dia-semana-calendario";
                elemento.textContent = dia;
                grelha.appendChild(elemento);
            });

            const primeiroDia = new Date(ano, mes, 1);
            const diaSemanaInicial = (primeiroDia.getDay() + 6) % 7;

            const inicioGrelha = new Date(
                ano,
                mes,
                1 - diaSemanaInicial
            );

            const hoje = formatarData(new Date());

            for (let i = 0; i < 42; i++) {
                const data = new Date(
                    inicioGrelha.getFullYear(),
                    inicioGrelha.getMonth(),
                    inicioGrelha.getDate() + i
                );

                const dataTexto = formatarData(data);

                const celula = document.createElement("div");
                celula.className = "celula-calendario";

                if (data.getMonth() !== mes) {
                    celula.classList.add("outro-mes");
                }

                if (dataTexto === hoje) {
                    celula.classList.add("dia-atual-calendario");
                }

                const numeroDia = document.createElement("div");
                numeroDia.className = "numero-dia-calendario";
                numeroDia.textContent = data.getDate();

                celula.appendChild(numeroDia);

                const tarefasDoDia = (tarefas || []).filter(tarefa => {
                    return (
                        tarefa.data_inicio &&
                        tarefa.data_fim &&
                        tarefa.data_inicio <= dataTexto &&
                        tarefa.data_fim >= dataTexto
                    );
                });

                tarefasDoDia.forEach(tarefa => {
                    const item = document.createElement("button");
                    item.type = "button";
                    item.className = "tarefa-calendario";
                    item.textContent = tarefa.descricao;
                    item.title = tarefa.descricao;

                    const precedente = tarefa.depende_de_id
                        ? tarefas.find(t => t.id === tarefa.depende_de_id)
                        : null;

                    const bloqueada = precedente &&
                        precedente.estado !== "Concluída";

                    if (bloqueada) {
                        item.classList.add("tarefa-calendario-bloqueada");
                        item.title = "Bloqueada — Aguarda: " + precedente.descricao;
                    } else if (tarefa.estado === "Concluída") {
                        item.classList.add("tarefa-calendario-concluida");
                    } else if (
                        tarefa.data_fim < hoje &&
                        tarefa.estado !== "Concluída"
                    ) {
                        item.classList.add("tarefa-calendario-atrasada");
                    } else if (tarefa.estado === "Em curso") {
                        item.classList.add("tarefa-calendario-em-curso");
                    } else {
                        item.classList.add("tarefa-calendario-por-iniciar");
                    }

                    item.addEventListener("click", () => {
                        mostrarFormularioTarefaPlaneamento(
                            obra.id,
                            tarefa,
                            obra
                        );
                    });

                    celula.appendChild(item);
                });

                grelha.appendChild(celula);
            }

            calendario.append(cabecalho, grelha);
        }

        desenharCalendario();
        detalhe.appendChild(calendario);
    }

    function exportarPlaneamentoObraPDF(obra, tarefas, progressoGlobal) {
        const jsPDF = window.jspdf?.jsPDF || window.jsPDF;

        if (!jsPDF) {
            mostrarMensagem("A biblioteca de PDF não está disponível.");
            return;
        }

        const doc = new jsPDF();

        const dados = obra.dados_origem || {};
        const margem = 15;
        const largura = 180;
        let y = 20;

        function verificarEspaco(altura) {
            if (y + altura > 280) {
                doc.addPage();
                y = 20;
            }
        }

        function adicionarTexto(rotulo, valor) {
            const texto = String(valor || "Não indicado");
            const linhas = doc.splitTextToSize(texto, largura - 5);
            const altura = linhas.length * 5 + 9;

            verificarEspaco(altura);

            doc.setFont("helvetica", "bold");
            doc.text(rotulo, margem, y);

            y += 6;

            doc.setFont("helvetica", "normal");
            doc.text(linhas, margem, y);

            y += linhas.length * 5 + 4;
        }

        // Cabeçalho
        doc.setFont("helvetica", "bold");
        doc.setFontSize(18);
        doc.text("PLANEAMENTO DE OBRA", margem, y);

        y += 12;

        doc.setFontSize(11);
        doc.text(
            "Orçamento: " + (obra.numero_orcamento || "Sem número"),
            margem,
            y
        );

        y += 8;

        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);

        doc.text(
            "Data de emissão: " + new Date().toLocaleDateString("pt-PT"),
            margem,
            y
        );

        y += 12;

        // Dados da obra
        doc.setFont("helvetica", "bold");
        doc.setFontSize(13);
        doc.text("IDENTIFICAÇÃO DA OBRA", margem, y);

        y += 9;

        doc.setFontSize(10);

        adicionarTexto("Cliente:", dados.cliente);
        adicionarTexto("Morada da obra:", dados.moradaObra);
        adicionarTexto("Progresso global:", Math.round(progressoGlobal) + "%");
        adicionarTexto("Total de tarefas:", tarefas.length);

        // Lista de tarefas
        y += 3;

        verificarEspaco(15);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(13);
        doc.text("LISTA DE TAREFAS", margem, y);

        y += 10;

        doc.setFontSize(10);

        if (!tarefas || tarefas.length === 0) {
            doc.setFont("helvetica", "normal");
            doc.text("Ainda não existem tarefas registadas.", margem, y);
        } else {
            tarefas.forEach((tarefa, indice) => {
                const precedente = tarefa.depende_de_id
                    ? tarefas.find(item => item.id === tarefa.depende_de_id)
                    : null;

                const dependencia = precedente
                    ? precedente.descricao
                    : "Nenhuma";

                const bloqueada = precedente &&
                    precedente.estado !== "Concluída";

                const inicio = tarefa.data_inicio
                    ? new Date(tarefa.data_inicio + "T00:00:00").toLocaleDateString("pt-PT")
                    : "Não definido";

                const fim = tarefa.data_fim
                    ? new Date(tarefa.data_fim + "T00:00:00").toLocaleDateString("pt-PT")
                    : "Não definido";

                const observacoes = tarefa.observacoes || "Sem observações";

                const campos = [
                    "Tarefa " + (indice + 1) + ": " + tarefa.descricao,
                    "Início: " + inicio,
                    "Fim: " + fim,
                    "Estado: " + tarefa.estado,
                    "Progresso: " + tarefa.progresso + "%",
                    "Depende de: " + dependencia,
                    bloqueada ? "ATENÇÃO: Tarefa bloqueada" : "",
                    "Observações: " + observacoes
                ].filter(Boolean);

                const linhas = [];

                campos.forEach(campo => {
                    const partes = doc.splitTextToSize(campo, largura - 5);
                    linhas.push(...partes);
                });

                const altura = linhas.length * 5 + 12;

                verificarEspaco(altura);

                doc.setDrawColor(210, 218, 228);
                doc.roundedRect(margem, y - 5, largura, altura, 2, 2);

                doc.setFont("helvetica", "normal");

                let posicaoY = y;

                campos.forEach((campo, i) => {
                    if (campo.startsWith("Tarefa ")) {
                        doc.setFont("helvetica", "bold");
                    } else {
                        doc.setFont("helvetica", "normal");
                    }

                    const partes = doc.splitTextToSize(campo, largura - 10);
                    doc.text(partes, margem + 4, posicaoY);
                    posicaoY += partes.length * 5;
                });

                y += altura + 5;
            });
        }

        // Numeração das páginas
        const totalPaginas = doc.internal.getNumberOfPages();

        for (let pagina = 1; pagina <= totalPaginas; pagina++) {
            doc.setPage(pagina);
            doc.setFontSize(8);
            doc.setFont("helvetica", "normal");

            doc.text(
                "OrçaFácil | Planeamento de Obras | Página " +
                pagina + " de " + totalPaginas,
                margem,
                290
            );
        }

        const numero = (obra.numero_orcamento || "obra")
            .toString()
            .replace(/[^\w-]/g, "_");

        doc.save("Planeamento_" + numero + ".pdf");

        mostrarMensagem("Planeamento exportado para PDF com sucesso!");
    }


    async function mostrarTarefasPlaneamento(obra) {
        const lista = document.getElementById("listaPlaneamentoObras");
        const detalhe = document.getElementById("detalhePlaneamentoObra");

        if (!detalhe) return;

        if (lista) lista.hidden = true;

        detalhe.hidden = false;
        detalhe.replaceChildren();

        const dados = obra.dados_origem || {};

        const titulo = document.createElement("h3");
        titulo.textContent =
            "Planeamento — Orçamento " + (obra.numero_orcamento || "Sem número");

        const cliente = document.createElement("p");
        cliente.textContent = "Cliente: " + (dados.cliente || "Não indicado");

        const voltar = document.createElement("button");
        voltar.type = "button";
        voltar.className = "secundario";
        voltar.textContent = "Voltar às obras";

        voltar.addEventListener("click", async () => {
            detalhe.hidden = true;
            if (lista) lista.hidden = false;
            await mostrarListaPlaneamentoObras();
        });

        const botaoAdicionar = document.createElement("button");
        botaoAdicionar.type = "button";
        botaoAdicionar.className = "primario";
        botaoAdicionar.textContent = "+ Adicionar tarefa";
        botaoAdicionar.title = "Adiciona uma nova tarefa ao planeamento da obra, permitindo definir a descrição, as datas e o progresso.";

        botaoAdicionar.addEventListener("click", () => {
            mostrarFormularioTarefaPlaneamento(obra.id, null, obra);
        });


        const botaoExportar = document.createElement("button");
        botaoExportar.type = "button";
        botaoExportar.className = "secundario";
        botaoExportar.textContent = "Exportar planeamento PDF";

        botaoExportar.addEventListener("click", () => {
            exportarPlaneamentoObraPDF(
                obra,
                tarefas || [],
                progressoGlobal
            );
        });

        const tituloTarefas = document.createElement("h3");
        tituloTarefas.textContent = "Tarefas da obra";

        const listaTarefas = document.createElement("div");
        listaTarefas.id = "listaTarefasPlaneamento";

        detalhe.append(voltar, titulo, cliente);

        const { data: tarefas, error } = await supabaseDados
            .from("orcafacil_obras_tarefas")
            .select("*")
            .eq("obra_id", obra.id)
            .order("data_inicio", { ascending: true });

        if (error) {
            console.error("Erro ao carregar tarefas:", error);
            detalhe.append("Não foi possível carregar as tarefas.");
            return;
        }

        const totalTarefas = tarefas?.length || 0;

        const progressoGlobal = totalTarefas > 0
            ? tarefas.reduce((soma, tarefa) => {
                return soma + Math.min(
                    100,
                    Math.max(0, Number(tarefa.progresso) || 0)
                );
            }, 0) / totalTarefas
            : 0;

        const painelProgresso = document.createElement("div");
        painelProgresso.className = "painel-progresso-global";

        painelProgresso.innerHTML = `
        <h3>Progresso global da obra</h3>
        <div class="valor-progresso-global">
            ${Math.round(progressoGlobal)}%
        </div>
        <div class="barra-progresso-tarefa">
            <div class="barra-progresso-tarefa-preenchimento"
                 style="width: ${progressoGlobal}%">
            </div>
        </div>
        <p>${totalTarefas} tarefa(s) no planeamento</p>
    `;

        detalhe.append(painelProgresso);

        // CRONOGRAMA DA OBRA

        const tituloCronograma = document.createElement("h3");
        tituloCronograma.textContent = "Cronograma da obra";

        const cronograma = document.createElement("div");
        cronograma.className = "cronograma-obra";

        const tarefasComDatas = (tarefas || []).filter(tarefa =>
            tarefa.data_inicio &&
            tarefa.data_fim &&
            !isNaN(Date.parse(tarefa.data_inicio)) &&
            !isNaN(Date.parse(tarefa.data_fim)) &&
            tarefa.data_fim >= tarefa.data_inicio
        );

        if (tarefasComDatas.length > 0) {
            const inicioProjeto = Math.min(
                ...tarefasComDatas.map(t => Date.parse(t.data_inicio + "T00:00:00"))
            );

            const fimProjeto = Math.max(
                ...tarefasComDatas.map(t => Date.parse(t.data_fim + "T00:00:00"))
            );

            const duracaoProjeto = Math.max(
                1,
                Math.round((fimProjeto - inicioProjeto) / 86400000) + 1
            );


            const agora = new Date();

            const hoje = new Date(
                agora.getFullYear(),
                agora.getMonth(),
                agora.getDate()
            ).getTime();

            const hojeNoCronograma =
                hoje >= inicioProjeto && hoje <= fimProjeto;

            const posicaoHoje =
                ((hoje - inicioProjeto) / 86400000) /
                duracaoProjeto * 100;


            tarefasComDatas.forEach(tarefa => {
                const linha = document.createElement("div");
                linha.className = "linha-cronograma";

                const nome = document.createElement("div");
                nome.className = "nome-tarefa-cronograma";
                nome.textContent = tarefa.descricao;

                const datas = document.createElement("div");
                datas.className = "datas-tarefa-cronograma";
                datas.textContent =
                    new Date(tarefa.data_inicio + "T00:00:00").toLocaleDateString("pt-PT") +
                    " – " +
                    new Date(tarefa.data_fim + "T00:00:00").toLocaleDateString("pt-PT");

                const faixa = document.createElement("div");
                faixa.className = "faixa-cronograma";

                const barra = document.createElement("div");
                barra.className = "barra-cronograma";

                const inicioTarefa = Date.parse(tarefa.data_inicio + "T00:00:00");
                const fimTarefa = Date.parse(tarefa.data_fim + "T00:00:00");

                const deslocamento =
                    ((inicioTarefa - inicioProjeto) / 86400000) /
                    duracaoProjeto * 100;

                const duracao =
                    (Math.round((fimTarefa - inicioTarefa) / 86400000) + 1) /
                    duracaoProjeto * 100;

                barra.style.left = deslocamento + "%";
                barra.style.width = Math.max(duracao, 1) + "%";


                const estadoTarefa = tarefa.estado;

                // Verificar se a tarefa está bloqueada por uma dependência
                const tarefaPrecedente = tarefa.depende_de_id
                    ? tarefas.find(item => item.id === tarefa.depende_de_id)
                    : null;

                const tarefaBloqueada = tarefaPrecedente &&
                    tarefaPrecedente.estado !== "Concluída";

                if (estadoTarefa === "Concluída") {
                    barra.classList.add("cronograma-concluido");
                } else if (fimTarefa < hoje && estadoTarefa !== "Concluída") {
                    barra.classList.add("cronograma-atrasado");
                } else if (estadoTarefa === "Em curso") {
                    barra.classList.add("cronograma-em-curso");
                } else {
                    barra.classList.add("cronograma-por-iniciar");
                }

                if (tarefaBloqueada) {
                    barra.classList.add("cronograma-bloqueado");
                    barra.title = "BLOQUEADA — Aguarda: " + tarefaPrecedente.descricao;
                } else {
                    barra.title = tarefa.descricao;
                }

                const percentagemTarefa = Math.min(
                    100,
                    Math.max(0, Number(tarefa.progresso) || 0)
                );

                barra.textContent = percentagemTarefa + "%";

                faixa.appendChild(barra);


                if (hojeNoCronograma) {
                    const linhaHoje = document.createElement("div");
                    linhaHoje.className = "linha-hoje-cronograma";
                    linhaHoje.style.left = posicaoHoje + "%";
                    linhaHoje.title = "Hoje";

                    faixa.appendChild(linhaHoje);
                }


                linha.append(nome, datas, faixa);
                cronograma.appendChild(linha);
            });
        } else {
            cronograma.textContent =
                "Ainda não existem tarefas com datas de início e fim definidas.";
        }

        detalhe.append(tituloCronograma, cronograma);

        // Calendário mensal da obra

        // Calendário mensal da obra, inicialmente escondido

        const botaoCalendario = document.createElement("button");
        botaoCalendario.type = "button";
        botaoCalendario.className = "secundario";
        botaoCalendario.textContent = "Mostrar calendário";

        const areaCalendario = document.createElement("div");
        areaCalendario.id = "areaCalendarioObras";
        areaCalendario.hidden = true;

        botaoCalendario.addEventListener("click", () => {
            const vaiMostrar = areaCalendario.hidden;

            areaCalendario.hidden = !vaiMostrar;

            botaoCalendario.textContent = vaiMostrar
                ? "Esconder calendário"
                : "Mostrar calendário";

            if (vaiMostrar && !areaCalendario.hasChildNodes()) {
                mostrarCalendarioMensalObras(
                    tarefas || [],
                    areaCalendario,
                    obra
                );
            }
        });

        detalhe.append(botaoCalendario, areaCalendario);


        detalhe.append(
            botaoAdicionar,
            botaoExportar,
            tituloTarefas,
            listaTarefas
        );

        if (!tarefas || tarefas.length === 0) {
            listaTarefas.textContent = "Ainda não existem tarefas nesta obra.";
            return;
        }

        tarefas.forEach(tarefa => {
            const cartao = document.createElement("article");
            cartao.className = "cartao-obra";

            // Verificar dependência da tarefa
            const tarefaPrecedente = tarefa.depende_de_id
                ? tarefas.find(item => item.id === tarefa.depende_de_id)
                : null;

            const tarefaBloqueada = tarefaPrecedente &&
                tarefaPrecedente.estado !== "Concluída";

            if (tarefaPrecedente) {
                const avisoDependencia = document.createElement("p");

                if (tarefaBloqueada) {
                    avisoDependencia.textContent =
                        "⛔ BLOQUEADA — Aguarda a conclusão de: " +
                        tarefaPrecedente.descricao;

                    avisoDependencia.style.background = "#fee2e2";
                    avisoDependencia.style.color = "#991b1b";
                } else {
                    avisoDependencia.textContent =
                        "✓ Dependência concluída: " +
                        tarefaPrecedente.descricao;

                    avisoDependencia.style.background = "#dcfce7";
                    avisoDependencia.style.color = "#166534";
                }

                avisoDependencia.style.padding = "10px";
                avisoDependencia.style.borderRadius = "8px";
                avisoDependencia.style.fontWeight = "600";
                avisoDependencia.style.margin = "10px 0";

                cartao.appendChild(avisoDependencia);
            }

            const nome = document.createElement("h4");
            nome.textContent = tarefa.descricao;

            const datas = document.createElement("p");
            datas.textContent =
                "Início: " + (tarefa.data_inicio || "Não definido") +
                " | Fim: " + (tarefa.data_fim || "Não definido");

            const estado = document.createElement("p");
            estado.textContent = "Estado: " + tarefa.estado;

            const progresso = document.createElement("p");
            progresso.textContent = "Progresso: " + tarefa.progresso + "%";
            progresso.title = "Percentagem de conclusão da tarefa: 0% significa por iniciar e 100% significa concluída.";

            const barraProgresso = document.createElement("div");
            barraProgresso.className = "barra-progresso-tarefa";

            const preenchimentoProgresso = document.createElement("div");
            preenchimentoProgresso.className =
                "barra-progresso-tarefa-preenchimento";

            const percentagem = Math.min(
                100,
                Math.max(0, Number(tarefa.progresso) || 0)
            );

            preenchimentoProgresso.style.width = percentagem + "%";
            barraProgresso.appendChild(preenchimentoProgresso);

            const observacoes = document.createElement("p");
            observacoes.textContent =
                "Observações: " + (tarefa.observacoes || "Sem observações");

            const botaoEditar = document.createElement("button");
            botaoEditar.type = "button";
            botaoEditar.className = "secundario";
            botaoEditar.textContent = "Editar tarefa";

            botaoEditar.addEventListener("click", () => {
                mostrarFormularioTarefaPlaneamento(obra.id, tarefa, obra);
            });

            const botaoEliminar = document.createElement("button");
            botaoEliminar.type = "button";
            botaoEliminar.className = "secundario";
            botaoEliminar.textContent = "Eliminar tarefa";

            botaoEliminar.addEventListener("click", async () => {
                const confirmar = confirm(
                    "Tens a certeza de que pretendes eliminar esta tarefa?"
                );

                if (!confirmar) return;

                botaoEliminar.disabled = true;

                try {
                    const { error } = await supabaseDados
                        .from("orcafacil_obras_tarefas")
                        .delete()
                        .eq("id", tarefa.id)
                        .eq("obra_id", obra.id);

                    if (error) throw error;

                    mostrarMensagem("Tarefa eliminada com sucesso!");
                    await mostrarTarefasPlaneamento(obra);

                } catch (erro) {
                    console.error("Erro ao eliminar tarefa:", erro);
                    mostrarMensagem(
                        "Não foi possível eliminar a tarefa: " + erro.message
                    );
                    botaoEliminar.disabled = false;
                }
            });

            cartao.append(
                nome,
                datas,
                estado,
                progresso,
                barraProgresso,
                observacoes,
                botaoEditar,
                botaoEliminar
            );

            listaTarefas.appendChild(cartao);
        });
    }


    async function mostrarFormularioTarefaPlaneamento(obraId, tarefa = null, obra = null) {
        const detalhe = document.getElementById("detalhePlaneamentoObra");

        if (!detalhe) return;

        const formularioAnterior = document.getElementById("formularioTarefaPlaneamento");

        if (formularioAnterior) {
            formularioAnterior.remove();
        }

        // Carregar tarefas da mesma obra para criar as dependências
        const { data: tarefasExistentes, error: erroTarefas } = await supabaseDados
            .from("orcafacil_obras_tarefas")
            .select("id, descricao, depende_de_id")
            .eq("obra_id", obraId);

        if (erroTarefas) {
            console.error("Erro ao carregar tarefas:", erroTarefas);
            mostrarMensagem("Não foi possível carregar as tarefas existentes.");
            return;
        }

        const tarefas = tarefasExistentes || [];

        // Identificar tarefas que não podem ser selecionadas
        // porque criariam uma dependência circular
        const tarefasBloqueadas = new Set();

        if (tarefa) {
            let idsParaVerificar = [tarefa.id];

            while (idsParaVerificar.length > 0) {
                const idAtual = idsParaVerificar.shift();

                tarefas.forEach(item => {
                    if (
                        item.depende_de_id === idAtual &&
                        !tarefasBloqueadas.has(item.id)
                    ) {
                        tarefasBloqueadas.add(item.id);
                        idsParaVerificar.push(item.id);
                    }
                });
            }
        }

        const formulario = document.createElement("div");
        formulario.id = "formularioTarefaPlaneamento";
        formulario.className = "formulario-pagamento-obra";
        formulario.classList.add("formulario-tarefa-planeamento");

        const titulo = document.createElement("h3");
        titulo.textContent = tarefa ? "Editar tarefa" : "Nova tarefa";

        const campoDescricao = document.createElement("input");
        campoDescricao.type = "text";
        campoDescricao.placeholder = "Descrição da tarefa";
        campoDescricao.value = tarefa?.descricao || "";
        campoDescricao.required = true;

        const campoInicio = document.createElement("input");
        campoInicio.type = "date";
        campoInicio.value = tarefa?.data_inicio || "";

        const campoFim = document.createElement("input");
        campoFim.type = "date";
        campoFim.value = tarefa?.data_fim || "";

        // Campo de dependência
        const labelDependencia = document.createElement("label");
        labelDependencia.textContent = "Depende da tarefa";

        const campoDependencia = document.createElement("select");

        const opcaoNenhuma = document.createElement("option");
        opcaoNenhuma.value = "";
        opcaoNenhuma.textContent = "Nenhuma dependência";
        campoDependencia.appendChild(opcaoNenhuma);

        tarefas.forEach(item => {
            if (item.id === tarefa?.id || tarefasBloqueadas.has(item.id)) {
                return;
            }

            const opcao = document.createElement("option");
            opcao.value = item.id;
            opcao.textContent = item.descricao;

            if (item.id === tarefa?.depende_de_id) {
                opcao.selected = true;
            }

            campoDependencia.appendChild(opcao);
        });

        const campoEstado = document.createElement("select");

        ["Por iniciar", "Em curso", "Concluída"].forEach(estado => {
            const opcao = document.createElement("option");
            opcao.value = estado;
            opcao.textContent = estado;

            if ((tarefa?.estado || "Por iniciar") === estado) {
                opcao.selected = true;
            }

            campoEstado.appendChild(opcao);
        });

        const grupoProgresso = document.createElement("div");
        grupoProgresso.className = "grupo-progresso-tarefa";

        const linhaProgresso = document.createElement("div");
        linhaProgresso.className = "linha-progresso-tarefa";

        const etiquetaProgresso = document.createElement("label");
        etiquetaProgresso.textContent = "Percentagem de acabamento";

        const valorProgresso = document.createElement("strong");
        valorProgresso.textContent = `${tarefa?.progresso ?? 0}%`;

        const campoProgresso = document.createElement("input");
        campoProgresso.type = "range";
        campoProgresso.min = "0";
        campoProgresso.max = "100";
        campoProgresso.step = "5";
        campoProgresso.value = tarefa?.progresso ?? 0;
        campoProgresso.title = "Arrasta para definir a percentagem de acabamento.";

        campoProgresso.addEventListener("input", () => {
            valorProgresso.textContent = `${campoProgresso.value}%`;
        });

        linhaProgresso.append(etiquetaProgresso, valorProgresso);
        grupoProgresso.append(linhaProgresso, campoProgresso);
        campoEstado.addEventListener("change", () => {

            const dependenciaId = campoDependencia.value;

            const tarefaPrecedente = dependenciaId
                ? tarefas.find(item => item.id === dependenciaId)
                : null;

            const dependenciaConcluida =
                !tarefaPrecedente ||
                tarefaPrecedente.estado === "Concluída";

            if (
                !dependenciaConcluida &&
                campoEstado.value !== "Por iniciar"
            ) {
                mostrarMensagem(
                    "Esta tarefa está bloqueada. Primeiro tens de concluir: " +
                    tarefaPrecedente.descricao
                );

                campoEstado.value = "Por iniciar";
                campoProgresso.value = 0;
                return;
            }

            if (campoEstado.value === "Concluída") {
                campoProgresso.value = 100;
            } else if (campoEstado.value === "Por iniciar") {
                campoProgresso.value = 0;
            }
        });

        const campoObservacoes = document.createElement("textarea");
        campoObservacoes.placeholder = "Observações (opcional)";
        campoObservacoes.value = tarefa?.observacoes || "";

        const guardar = document.createElement("button");
        guardar.type = "button";
        guardar.className = "primario";
        guardar.textContent = tarefa ? "Guardar alterações" : "Guardar tarefa";

        const cancelar = document.createElement("button");
        cancelar.type = "button";
        cancelar.className = "secundario";
        cancelar.textContent = "Cancelar";

        cancelar.addEventListener("click", () => {
            formulario.remove();
        });

        guardar.addEventListener("click", async () => {
            const descricao = campoDescricao.value.trim();
            const progresso = Number(campoProgresso.value);

            if (!descricao) {
                mostrarMensagem("Indica a descrição da tarefa.");
                return;
            }

            if (
                campoProgresso.value.trim() === "" ||
                !Number.isFinite(progresso) ||
                progresso < 0 ||
                progresso > 100
            ) {
                mostrarMensagem("O progresso deve estar entre 0 e 100.");
                return;
            }

            if (
                campoInicio.value &&
                campoFim.value &&
                campoFim.value < campoInicio.value
            ) {
                mostrarMensagem("A data de fim não pode ser anterior à data de início.");
                return;
            }

            const dependenciaId = campoDependencia.value;

            const tarefaPrecedente = dependenciaId
                ? tarefas.find(item => item.id === dependenciaId)
                : null;

            if (
                tarefaPrecedente &&
                tarefaPrecedente.estado !== "Concluída" &&
                campoEstado.value !== "Por iniciar"
            ) {
                mostrarMensagem(
                    "Não podes iniciar esta tarefa. Primeiro tens de concluir: " +
                    tarefaPrecedente.descricao
                );
                return;
            }

            guardar.disabled = true;

            try {
                const dadosTarefa = {
                    descricao: descricao,
                    data_inicio: campoInicio.value || null,
                    data_fim: campoFim.value || null,
                    estado: campoEstado.value,
                    progresso: progresso,
                    observacoes: campoObservacoes.value.trim() || null,
                    depende_de_id: campoDependencia.value || null,
                    updated_at: new Date().toISOString()
                };

                let error;

                if (tarefa) {
                    const resultado = await supabaseDados
                        .from("orcafacil_obras_tarefas")
                        .update(dadosTarefa)
                        .eq("id", tarefa.id)
                        .eq("obra_id", obraId);

                    error = resultado.error;
                } else {
                    const { data: utilizador, error: erroUtilizador } =
                        await supabaseDados.auth.getUser();

                    if (erroUtilizador || !utilizador.user) {
                        throw new Error("Não foi possível identificar a conta.");
                    }

                    const resultado = await supabaseDados
                        .from("orcafacil_obras_tarefas")
                        .insert({
                            ...dadosTarefa,
                            user_id: utilizador.user.id,
                            obra_id: obraId
                        });

                    error = resultado.error;
                }

                if (error) throw error;

                mostrarMensagem(
                    tarefa
                        ? "Tarefa atualizada com sucesso!"
                        : "Tarefa guardada com sucesso!"
                );

                if (obra) {
                    await mostrarTarefasPlaneamento(obra);
                } else {
                    const tituloAtual = detalhe.querySelector("h3");

                    const numero = tituloAtual
                        ? tituloAtual.textContent.replace("Planeamento — Orçamento ", "")
                        : "";

                    await mostrarTarefasPlaneamento({
                        id: obraId,
                        numero_orcamento: numero,
                        dados_origem: {}
                    });
                }

            } catch (erro) {
                console.error("Erro ao guardar tarefa:", erro);
                mostrarMensagem("Não foi possível guardar a tarefa: " + erro.message);
                guardar.disabled = false;
            }
        });

        formulario.append(titulo, campoDescricao, campoInicio, campoFim,
            labelDependencia, campoDependencia, campoEstado, grupoProgresso,
            campoObservacoes, guardar, cancelar);
            
        const botaoAdicionar = Array.from(detalhe.querySelectorAll("button"))
            .find(botao => botao.textContent.trim() === "+ Adicionar tarefa");

        if (botaoAdicionar) {
            botaoAdicionar.insertAdjacentElement("afterend", formulario);
        } else {
            detalhe.appendChild(formulario);
        }
    }


    async function abrirFichaObra(obra) {
        const lista = document.getElementById("listaObras");
        const detalhe = document.getElementById("detalheObra");

        if (!lista || !detalhe || !obra) return;

        try {
            // Consultar a obra e obter os dados sincronizados.
            const { data: registoObra, error: erroObra } =
                await supabaseDados
                    .from("orcafacil_obras")
                    .select(`
                    orcamento_id,
                    estado_obra,
                    dados_origem,
                    dados_atualizados,
                    dados_estimados_inicio,
                    iniciada_em
                `)
                    .eq("id", obra.id)
                    .single();

            if (erroObra) throw erroObra;

            // Os dados sincronizados da obra têm prioridade.
            let dados = registoObra.dados_atualizados;

            // Se ainda não houver dados sincronizados,
            // consultar o orçamento atual.
            if (!dados || Object.keys(dados).length === 0) {
                const { data: registoOrcamento, error: erroOrcamento } =
                    await supabaseDados
                        .from("orcafacil_orcamentos")
                        .select("dados")
                        .eq("id", registoObra.orcamento_id)
                        .single();

                if (erroOrcamento) throw erroOrcamento;

                dados = registoOrcamento.dados || {};
            }

            // Última alternativa: fotografia original da obra.
            if (!dados || Object.keys(dados).length === 0) {
                dados = registoObra.dados_origem || {};
            }

            detalhe.replaceChildren();

            const titulo = document.createElement("h2");
            titulo.textContent =
                "Ficha da obra — " +
                (obra.numero_orcamento || "Sem número");

            detalhe.appendChild(titulo);

            const campos = [
                ["Cliente", dados.cliente],
                ["Morada da obra", dados.moradaObra],
                ["Empresa", dados.empresa],
                ["NIF", dados.nifEmpresa || dados.nif],
                ["Contacto", dados.contacto],
                ["Número do orçamento", dados.numero],
                ["Data do orçamento", dados.data],
                ["Estado da obra", registoObra.estado_obra],
                ["Condições e observações", dados.notas]
            ];

            campos.forEach(([nome, valor]) => {
                const linha = document.createElement("p");
                linha.textContent =
                    nome + ": " + (valor || "Não indicado");

                detalhe.appendChild(linha);
            });

            const tituloTrabalhos = document.createElement("h3");
            tituloTrabalhos.textContent = "Trabalhos da obra";
            detalhe.appendChild(tituloTrabalhos);

            const tabela = document.createElement("table");
            tabela.className = "tabela-trabalhos-obra";

            const cabecalho = document.createElement("thead");
            const linhaCabecalho = document.createElement("tr");

            [
                "Descrição",
                "Quantidade",
                "Preço unitário",
                "Valor s/ IVA",
                "IVA",
                "Total c/ IVA",
                "Custo previsto"
            ].forEach(texto => {
                const th = document.createElement("th");
                th.textContent = texto;
                linhaCabecalho.appendChild(th);
            });

            cabecalho.appendChild(linhaCabecalho);
            tabela.appendChild(cabecalho);

            const corpo = document.createElement("tbody");

            const formatarEuros = valor =>
                Number(valor || 0).toLocaleString("pt-PT", {
                    style: "currency",
                    currency: "EUR"
                });

            const items = Array.isArray(dados.items)
                ? dados.items
                : [];

            items.forEach(item => {
                const linha = document.createElement("tr");

                const base = Number(item.base ?? (
                    Number(item.quantidade || 0) *
                    Number(item.preco || 0)
                ));

                const iva = Number(item.iva ?? (
                    base * Number(item.taxa || 0) / 100
                ));

                const total = base + iva;

                const valores = [
                    item.descricao || "",
                    (item.quantidade || 0) + " " +
                    (item.unidade || "un."),
                    formatarEuros(item.preco),
                    formatarEuros(base),
                    (item.taxa || 0) + "%",
                    formatarEuros(total),
                    formatarEuros(item.custoTotal)
                ];

                valores.forEach(valor => {
                    const td = document.createElement("td");
                    td.textContent = String(valor);
                    linha.appendChild(td);
                });

                corpo.appendChild(linha);
            });

            tabela.appendChild(corpo);
            detalhe.appendChild(tabela);

            if (items.length === 0) {
                const aviso = document.createElement("p");
                aviso.textContent =
                    "Não existem trabalhos registados neste orçamento.";

                detalhe.appendChild(aviso);
            }

            const voltar = document.createElement("button");
            voltar.type = "button";
            voltar.className = "secundario";
            voltar.textContent = "Voltar às obras";

            voltar.addEventListener("click", () => {
                detalhe.hidden = true;
                lista.hidden = false;
            });

            detalhe.appendChild(voltar);

            lista.hidden = true;
            detalhe.hidden = false;

            // Utilizar os mesmos dados na análise financeira.
            await mostrarResumoFinanceiroObra({
                ...obra,
                ...registoObra,
                dados_atualizados: dados
            });

            await mostrarTrabalhosAdicionais(obra.id);

            await mostrarCustosReaisObra(obra.id);

            await mostrarPagamentosObra(obra.id);

        } catch (erro) {
            console.error("Erro ao abrir ficha da obra:", erro);

            mostrarMensagem(
                "Não foi possível carregar a ficha da obra: " +
                erro.message
            );
        }
    }



    async function mostrarResumoFinanceiroObra(obra) {
        const detalhe = document.getElementById("detalheObra");
        if (!detalhe || !obra) return;

        const dadosOrigem = obra.dados_origem || {};
        const dadosVenda = obra.dados_atualizados || dadosOrigem;

        // Se a obra já foi iniciada, utiliza a fotografia dos custos
        // guardada nesse momento. Se ainda estiver planeada,
        // utiliza os dados atuais do orçamento.
        const dadosEstimados =
            obra.dados_estimados_inicio || dadosVenda;

        const trabalhosOriginais = Array.isArray(dadosEstimados.items)
            ? dadosEstimados.items
            : [];

        const trabalhosAtuais = Array.isArray(dadosVenda.items)
            ? dadosVenda.items
            : [];
        // Consultar trabalhos adicionais da obra
        const { data: trabalhosAdicionais, error: erroAdicionais } =
            await supabaseDados
                .from("orcafacil_obras_adicionais")
                .select("dados")
                .eq("obra_id", obra.id);

        if (erroAdicionais) {
            console.error(
                "Erro ao consultar trabalhos adicionais:",
                erroAdicionais
            );

            mostrarMensagem(
                "Não foi possível calcular os trabalhos adicionais."
            );

            return;
        }

        const adicionais = (trabalhosAdicionais || [])
            .map(registo => registo.dados || {});

        const valorVendaAdicional = adicionais.reduce(
            (total, item) => total + Number(
                item.base ??
                (Number(item.quantidade || 0) * Number(item.preco || 0))
            ),
            0
        );

        const custoPrevistoAdicional = adicionais.reduce(
            (total, item) => total + Number(item.custoTotal || 0),
            0
        );

        const euros = valor =>
            Number(valor || 0).toLocaleString("pt-PT", {
                style: "currency",
                currency: "EUR"
            });

        // Valor de venda atualizado, sem IVA
        const valorVenda = trabalhosAtuais.reduce((total, item) => {
            const base = Number(
                item.base ??
                (Number(item.quantidade || 0) *
                    Number(item.preco || 0))
            );

            return total + base;
        }, valorVendaAdicional);

        // Verificar se todos os trabalhos originais têm custo estimado
        const custosEstimadosCompletos =
            trabalhosOriginais.length > 0 &&
            trabalhosOriginais.every(item =>
                (item.custo !== undefined &&
                    item.custo !== null &&
                    item.custo !== "") ||
                (item.custoTotal !== undefined &&
                    item.custoTotal !== null &&
                    item.custoTotal !== "")
            );

        // Calcular custos estimados a partir do orçamento original
        const totalEstimado = trabalhosOriginais.reduce((total, item) => {
            const custoLinha =
                item.custoTotal !== undefined &&
                    item.custoTotal !== null &&
                    item.custoTotal !== ""
                    ? Number(item.custoTotal)
                    : Number(item.quantidade || 0) *
                    Number(item.custo || 0);

            return total + custoLinha;
        }, 0);

        // Calcular os custos previstos dos trabalhos atuais
        const custoPrevistoTrabalhosAtuais = trabalhosAtuais.reduce(
            (total, item) => {
                const custoLinha =
                    item.custoTotal !== undefined &&
                        item.custoTotal !== null &&
                        item.custoTotal !== ""
                        ? Number(item.custoTotal)
                        : Number(item.quantidade || 0) *
                        Number(item.custo || 0);

                return total + custoLinha;
            },
            0
        );

        // Somar os custos previstos dos trabalhos adicionais
        const totalCustosPrevistosAtuais =
            custoPrevistoTrabalhosAtuais + custoPrevistoAdicional;
        const lucroPrevisto =
            valorVenda - totalCustosPrevistosAtuais;

        const margemPrevista = valorVenda > 0
            ? (lucroPrevisto / valorVenda) * 100
            : 0;

        // Consultar os custos reais registados na obra
        const { data: custosReais, error } = await supabaseDados
            .from("orcafacil_obras_custos")
            .select("valor_total")
            .eq("obra_id", obra.id);

        if (error) {
            console.error("Erro ao consultar custos reais:", error);
            mostrarMensagem(
                "Não foi possível calcular os custos reais: " + error.message
            );
            return;
        }

        const totalReal = (custosReais || []).reduce(
            (total, custo) => total + Number(custo.valor_total || 0),
            0
        );

        const existemCustosReais =
            Array.isArray(custosReais) &&
            custosReais.length > 0;

        // Lucro real acumulado (provisório durante a execução)
        const lucroReal = existemCustosReais
            ? valorVenda - totalReal
            : null;

        const margemReal = existemCustosReais && valorVenda > 0
            ? (lucroReal / valorVenda) * 100
            : null;

        // Diferença entre custos reais acumulados e estimados
        const desvioCustos = custosEstimadosCompletos && existemCustosReais
            ? totalReal - totalEstimado
            : null;

        const desvioCustosAtualizados = existemCustosReais
            ? totalReal - totalCustosPrevistosAtuais
            : null;

        // Remover resumo anterior
        const secaoAnterior =
            document.getElementById("resumoFinanceiroObra");

        if (secaoAnterior) secaoAnterior.remove();

        const secao = document.createElement("section");
        secao.id = "resumoFinanceiroObra";

        const cabecalhoResumo = document.createElement("div");
        cabecalhoResumo.style.display = "flex";
        cabecalhoResumo.style.alignItems = "center";
        cabecalhoResumo.style.gap = "10px";

        const titulo = document.createElement("h3");
        titulo.textContent = "Resumo financeiro da obra";

        const botaoAjuda = document.createElement("button");
        botaoAjuda.type = "button";
        botaoAjuda.textContent = "?";
        botaoAjuda.title = "Como são calculados os valores?";
        botaoAjuda.className = "secundario";
        botaoAjuda.style.borderRadius = "50%";
        botaoAjuda.style.width = "30px";
        botaoAjuda.style.height = "30px";
        botaoAjuda.style.padding = "0";

        cabecalhoResumo.appendChild(titulo);

        botaoAjuda.addEventListener("click", () => {

            // Evitar abrir várias janelas
            const janelaAnterior = document.getElementById("janelaAjudaObra");
            if (janelaAnterior) janelaAnterior.remove();

            // Fundo escurecido
            const fundo = document.createElement("div");
            fundo.id = "janelaAjudaObra";

            fundo.style.cssText = `
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.65);
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        overflow-y: auto;
    `;

            // Janela principal
            const janela = document.createElement("div");

            janela.style.cssText = `
        background: white;
        color: #222;
        width: 100%;
        max-width: 700px;
        max-height: 85vh;
        overflow-y: auto;
        padding: 28px;
        border-radius: 12px;
        box-shadow: 0 10px 40px rgba(0,0,0,0.3);
        position: relative;
        font-family: Arial, sans-serif;
        line-height: 1.6;
    `;

            janela.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:15px; margin-bottom:15px;">
            <h2 style="margin:0;">Como funciona a gestão financeira da obra?</h2>

            <button type="button" id="fecharAjudaObra"
                style="font-size:24px; border:none; background:none; cursor:pointer; color:#555;">
                &times;
            </button>
        </div>

        <p style="color:#555;">
            O OrçaFácil acompanha a rentabilidade da obra através dos
            trabalhos contratados, dos custos previstos e das despesas
            efetivamente registadas.
        </p>

        <hr>

        <h3>1. Rentabilidade prevista</h3>

        <p>
            Mostra quanto se espera ganhar com a obra, tendo em conta
            os trabalhos e as quantidades atualmente registados,
            incluindo os trabalhos adicionais.
        </p>

        <div style="background:#f3f5f7; padding:16px; border-radius:8px;">
            <strong>Exemplo:</strong>

            <p>Valor de venda atual: 5.000 €</p>
            <p>Custos previstos atuais: 3.000 €</p>

            <hr>

            <p><strong>Lucro previsto:</strong> 5.000 € - 3.000 € = 2.000 €</p>
            <p><strong>Margem prevista:</strong> 2.000 € / 5.000 € × 100 = 40%</p>
        </div>

        <h3>2. Rentabilidade real</h3>

        <p>
            Apresenta os valores calculados com base nas despesas
            efetivamente registadas durante a execução da obra.
        </p>

        <div style="background:#f3f5f7; padding:16px; border-radius:8px;">
            <strong>Exemplo:</strong>

            <p>Valor de venda atual: 5.000 €</p>
            <p>Custos reais acumulados: 1.200 €</p>

            <hr>

            <p><strong>Lucro real acumulado:</strong> 5.000 € - 1.200 € = 3.800 €</p>
            <p><strong>Margem real acumulada:</strong> 3.800 € / 5.000 € × 100 = 76%</p>
        </div>

        <h3>3. Controlo de custos</h3>

        <p>
            Compara os custos reais acumulados com os custos previstos
            para a execução dos trabalhos.
        </p>

        <div style="background:#f3f5f7; padding:16px; border-radius:8px;">
            <strong>Exemplo:</strong>

            <p>Custos reais acumulados: 1.200 €</p>
            <p>Custos previstos atuais: 3.000 €</p>

            <hr>

            <p><strong>Desvio:</strong> 1.200 € - 3.000 € = -1.800 €</p>

            <p style="color:#16803c;">
                Um valor negativo significa que os custos reais
                acumulados são inferiores aos custos previstos.
            </p>

            <p style="color:#c0392b;">
                Um valor positivo significa que os custos reais
                acumulados ultrapassam os custos previstos.
            </p>
        </div>

        <h3>4. Trabalhos adicionais</h3>

        <p>
            Os trabalhos adicionais representam novos trabalhos
            acordados com o cliente. Aumentam o valor de venda da obra
            e os custos previstos, sendo considerados nos cálculos
            da rentabilidade.
        </p>

        <h3>5. Registo de custos reais</h3>

        <p>
            Sempre que regista uma despesa, o seu valor é acrescentado
            aos custos reais acumulados da obra.
        </p>

        <div style="background:#fff8e6; padding:14px; border-radius:8px;">
            <strong>Importante:</strong>
            <p style="margin-bottom:0;">
                Enquanto a obra estiver em execução, o lucro real
                e o desvio são valores provisórios. O resultado final
                depende de todas as despesas terem sido registadas.
            </p>
        </div>

        <div style="text-align:right; margin-top:24px;">
            <button type="button" id="fecharAjudaObraFinal"
                class="secundario">
                Fechar
            </button>
        </div>
    `;

            fundo.appendChild(janela);
            document.body.appendChild(fundo);

            // Fechar a janela
            const fecharJanela = () => fundo.remove();

            janela.querySelector("#fecharAjudaObra")
                .addEventListener("click", fecharJanela);

            janela.querySelector("#fecharAjudaObraFinal")
                .addEventListener("click", fecharJanela);

            // Fechar ao clicar fora da janela
            fundo.addEventListener("click", (evento) => {
                if (evento.target === fundo) {
                    fecharJanela();
                }
            });

            // Fechar com a tecla Escape
            const fecharComEscape = (evento) => {
                if (evento.key === "Escape") {
                    fecharJanela();
                    document.removeEventListener("keydown", fecharComEscape);
                }
            };

            document.addEventListener("keydown", fecharComEscape);
        });


        cabecalhoResumo.appendChild(botaoAjuda);
        secao.appendChild(cabecalhoResumo);
        const tituloPrevisto = document.createElement("h4");
        tituloPrevisto.textContent = "Rentabilidade prevista";
        secao.appendChild(tituloPrevisto);

        const indicadoresPrevistos = [
            ["Valor de venda atual", euros(valorVenda)],
            ["Custos previstos atuais", euros(totalCustosPrevistosAtuais)],
            ["Lucro previsto", euros(lucroPrevisto)],
            ["Margem prevista", margemPrevista.toFixed(2).replace(".", ",") + "%"]
        ];

        indicadoresPrevistos.forEach(([nome, valor]) => {
            const linha = document.createElement("p");
            linha.textContent = nome + ": " + valor;
            secao.appendChild(linha);
        });

        const tituloReal = document.createElement("h4");
        tituloReal.textContent = "Rentabilidade real";
        secao.appendChild(tituloReal);

        const indicadoresReais = [
            ["Custos reais acumulados", existemCustosReais
                ? euros(totalReal)
                : "Ainda sem custos registados"],
            ["Lucro real acumulado", existemCustosReais
                ? euros(lucroReal)
                : "Por calcular"],
            ["Margem real acumulada", margemReal !== null
                ? margemReal.toFixed(2).replace(".", ",") + "%"
                : "Por calcular"]
        ];

        indicadoresReais.forEach(([nome, valor]) => {
            const linha = document.createElement("p");
            linha.textContent = nome + ": " + valor;
            secao.appendChild(linha);
        });

        const tituloDesvio = document.createElement("h4");
        tituloDesvio.textContent = "Controlo de custos";
        secao.appendChild(tituloDesvio);


        // Desvio face à previsão atualizada
        const linhaDesvioAtualizado = document.createElement("p");

        if (desvioCustosAtualizados === null) {
            linhaDesvioAtualizado.textContent =
                "Desvio face à previsão atualizada: Por calcular";
        } else {
            linhaDesvioAtualizado.textContent =
                "Desvio face à previsão atualizada: " +
                euros(desvioCustosAtualizados) +
                (desvioCustosAtualizados > 0
                    ? " — acima do previsto"
                    : desvioCustosAtualizados < 0
                        ? " — abaixo do previsto"
                        : " — dentro do previsto");
        }

        secao.appendChild(linhaDesvioAtualizado);

        const nota = document.createElement("p");
        nota.textContent =
            "Nota: o lucro real e o desvio são valores acumulados e provisórios enquanto a obra estiver em execução.";
        secao.appendChild(nota);

        const tabela = detalhe.querySelector(".tabela-trabalhos-obra");

        if (tabela) {
            detalhe.insertBefore(secao, tabela);
        } else {
            detalhe.appendChild(secao);
        }
    }


    async function mostrarCustosReaisObra(obraId) {
        const detalhe = document.getElementById("detalheObra");
        if (!detalhe || !obraId) return;

        const secaoAnterior = document.getElementById("secaoCustosObra");
        if (secaoAnterior) secaoAnterior.remove();

        const secao = document.createElement("section");
        secao.id = "secaoCustosObra";

        const titulo = document.createElement("h3");
        titulo.textContent = "Custos reais da obra";
        secao.appendChild(titulo);

        const botaoAdicionar = document.createElement("button");
        botaoAdicionar.type = "button";
        botaoAdicionar.textContent = "+ Adicionar custo";
        botaoAdicionar.className = "primario";

        botaoAdicionar.addEventListener("click", () => {
            mostrarFormularioCusto(obraId);
        });

        secao.appendChild(botaoAdicionar);


        const lista = document.createElement("div");
        lista.id = "listaCustosObra";
        lista.textContent = "A carregar custos...";
        secao.appendChild(lista);

        detalhe.appendChild(secao);

        const { data, error } = await supabaseDados
            .from("orcafacil_obras_custos")
            .select(`
            id,
            categoria,
            descricao,
            fornecedor,
            data_custo,
            quantidade,
            unidade,
            custo_unitario,
            valor_total,
            observacoes
        `)
            .eq("obra_id", obraId)
            .order("data_custo", { ascending: false });

        if (error) {
            console.error("Erro ao carregar custos:", error);
            lista.textContent = "Não foi possível carregar os custos: " + error.message;
            return;
        }

        lista.replaceChildren();

        const euros = valor =>
            Number(valor || 0).toLocaleString("pt-PT", {
                style: "currency",
                currency: "EUR"
            });

        if (!data || data.length === 0) {
            lista.textContent = "Ainda não existem custos registados nesta obra.";
            return;
        }

        let totalCustos = 0;

        const totaisPorCategoria = {
            "Material": 0,
            "Mão de obra": 0,
            "Subempreitada": 0,
            "Outra despesa": 0
        };

        data.forEach(custo => {
            totalCustos += Number(custo.valor_total || 0);
            const categoria = Object.hasOwn(
                totaisPorCategoria,
                custo.categoria
            )
                ? custo.categoria
                : "Outra despesa";

            totaisPorCategoria[categoria] += Number(custo.valor_total || 0);
            const cartao = document.createElement("div");
            cartao.className = "cartao-custo-obra";

            const descricao = document.createElement("h4");
            descricao.textContent = custo.descricao;
            cartao.appendChild(descricao);

            const campos = [
                ["Categoria", custo.categoria],
                ["Fornecedor", custo.fornecedor],
                ["Data", custo.data_custo],
                ["Quantidade", Number(custo.quantidade || 0) + " " + (custo.unidade || "un.")],
                ["Custo unitário", euros(custo.custo_unitario)],
                ["Valor total", euros(custo.valor_total)],
                ["Observações", custo.observacoes]
            ];

            campos.forEach(([nome, valor]) => {
                if (!valor) return;

                const linha = document.createElement("p");
                linha.textContent = nome + ": " + valor;
                cartao.appendChild(linha);
            });
            const acoes = document.createElement("div");
            acoes.className = "acoes-custo-obra";

            const botaoEditar = document.createElement("button");
            botaoEditar.type = "button";
            botaoEditar.textContent = "Editar";
            botaoEditar.className = "secundario";

            botaoEditar.addEventListener("click", () => {
                mostrarFormularioCusto(obraId, custo);
            });

            const botaoEliminar = document.createElement("button");
            botaoEliminar.type = "button";
            botaoEliminar.textContent = "Eliminar";
            botaoEliminar.className = "secundario";

            botaoEliminar.addEventListener("click", async () => {
                const confirmar = confirm(
                    "Tens a certeza de que pretendes eliminar este custo?"
                );

                if (!confirmar) return;

                const { error } = await supabaseDados
                    .from("orcafacil_obras_custos")
                    .delete()
                    .eq("id", custo.id)
                    .eq("obra_id", obraId);

                if (error) {
                    console.error("Erro ao eliminar custo:", error);
                    mostrarMensagem("Não foi possível eliminar o custo: " + error.message);
                    return;
                }

                mostrarMensagem("Custo eliminado com sucesso.");
                await mostrarCustosReaisObra(obraId);
            });

            acoes.append(botaoEditar, botaoEliminar);
            cartao.appendChild(acoes);
            lista.appendChild(cartao);
        });

        // RESUMO DOS CUSTOS POR CATEGORIA

        const resumo = document.createElement("div");
        resumo.className = "resumo-custos-categorias";

        const tituloResumo = document.createElement("h4");
        tituloResumo.textContent = "Resumo por categoria";
        resumo.appendChild(tituloResumo);

        Object.entries(totaisPorCategoria).forEach(([categoria, valor]) => {
            const linha = document.createElement("div");
            linha.className = "linha-resumo-categoria";

            const nome = document.createElement("span");
            nome.textContent = categoria;

            const montante = document.createElement("strong");
            montante.textContent = euros(valor);

            linha.append(nome, montante);
            resumo.appendChild(linha);
        });

        lista.appendChild(resumo);

        // TOTAL GERAL

        const total = document.createElement("h3");
        total.textContent = "Total de custos reais: " + euros(totalCustos);
        lista.appendChild(total);
    }

    async function mostrarFormularioPagamento(obraId, pagamento = null) {
        const detalhe = document.getElementById("detalheObra");
        if (!detalhe) return;

        const formularioAnterior = document.getElementById("formularioPagamentoObra");
        if (formularioAnterior) formularioAnterior.remove();

        const formulario = document.createElement("form");
        formulario.id = "formularioPagamentoObra";
        formulario.className = "formulario-pagamento-obra";

        const titulo = document.createElement("h3");
        titulo.textContent = pagamento ? "Editar pagamento" : "Registar pagamento";
        formulario.appendChild(titulo);

        function criarCampo(rotulo, tipo, valor = "", obrigatorio = false) {
            const grupo = document.createElement("div");
            grupo.className = "campo-pagamento-obra";

            const label = document.createElement("label");
            label.textContent = rotulo;

            const campo = document.createElement("input");
            campo.type = tipo;
            campo.value = valor ?? "";
            campo.required = obrigatorio;

            grupo.append(label, campo);
            formulario.appendChild(grupo);

            return campo;
        }

        const dataPagamento = criarCampo(
            "Data do pagamento",
            "date",
            pagamento?.data_pagamento ||
            new Date().toLocaleDateString("en-CA"),
            true
        );

        const valor = criarCampo(
            "Valor recebido (€)",
            "number",
            pagamento?.valor ?? "",
            true
        );

        valor.min = "0.01";
        valor.step = "0.01";

        const grupoMetodo = document.createElement("div");
        grupoMetodo.className = "campo-pagamento-obra";

        const labelMetodo = document.createElement("label");
        labelMetodo.textContent = "Método de pagamento";

        const metodo = document.createElement("select");

        [
            "Transferência bancária",
            "Dinheiro",
            "MB Way",
            "Multibanco",
            "Outro"
        ].forEach(opcao => {
            const option = document.createElement("option");
            option.value = opcao;
            option.textContent = opcao;
            metodo.appendChild(option);
        });

        metodo.value = pagamento?.metodo || "Transferência bancária";

        grupoMetodo.append(labelMetodo, metodo);
        formulario.appendChild(grupoMetodo);

        const referencia = criarCampo(
            "Referência",
            "text",
            pagamento?.referencia || ""
        );

        const grupoObservacoes = document.createElement("div");
        grupoObservacoes.className = "campo-pagamento-obra";

        const labelObservacoes = document.createElement("label");
        labelObservacoes.textContent = "Observações";

        const observacoes = document.createElement("textarea");
        observacoes.value = pagamento?.observacoes || "";
        observacoes.rows = 3;

        grupoObservacoes.append(labelObservacoes, observacoes);
        formulario.appendChild(grupoObservacoes);

        const acoes = document.createElement("div");
        acoes.className = "acoes-formulario-pagamento";

        const botaoGuardar = document.createElement("button");
        botaoGuardar.type = "submit";
        botaoGuardar.className = "primario";
        botaoGuardar.textContent = pagamento
            ? "Guardar alterações"
            : "Guardar pagamento";

        const botaoCancelar = document.createElement("button");
        botaoCancelar.type = "button";
        botaoCancelar.className = "secundario";
        botaoCancelar.textContent = "Cancelar";

        botaoCancelar.addEventListener("click", () => {
            formulario.remove();
        });

        acoes.append(botaoGuardar, botaoCancelar);
        formulario.appendChild(acoes);

        formulario.addEventListener("submit", async evento => {
            evento.preventDefault();

            const montante = Number(valor.value);

            if (!Number.isFinite(montante) || montante <= 0) {
                mostrarMensagem("Indica um valor de pagamento válido.");
                return;
            }

            const dadosPagamento = {
                data_pagamento: dataPagamento.value,
                valor: montante,
                metodo: metodo.value,
                referencia: referencia.value.trim() || null,
                observacoes: observacoes.value.trim() || null
            };

            botaoGuardar.disabled = true;
            botaoGuardar.textContent = "A guardar...";

            try {
                let resultado;

                if (pagamento) {
                    resultado = await supabaseDados
                        .from("orcafacil_obras_pagamentos")
                        .update(dadosPagamento)
                        .eq("id", pagamento.id)
                        .eq("obra_id", obraId);
                } else {
                    resultado = await supabaseDados
                        .from("orcafacil_obras_pagamentos")
                        .insert({
                            ...dadosPagamento,
                            obra_id: obraId,
                            user_id: (await supabaseDados.auth.getUser()).data.user.id
                        });
                }

                if (resultado.error) throw resultado.error;

                mostrarMensagem(
                    pagamento
                        ? "Pagamento atualizado com sucesso."
                        : "Pagamento registado com sucesso."
                );

                formulario.remove();
                await mostrarPagamentosObra(obraId);

            } catch (erro) {
                console.error("Erro ao guardar pagamento:", erro);
                mostrarMensagem("Não foi possível guardar o pagamento: " + erro.message);
                botaoGuardar.disabled = false;
                botaoGuardar.textContent = pagamento
                    ? "Guardar alterações"
                    : "Guardar pagamento";
            }
        });

        detalhe.appendChild(formulario);
    }


    async function mostrarPagamentosObra(obraId) {
        const detalhe = document.getElementById("detalheObra");
        if (!detalhe || !obraId) return;

        const secaoAnterior = document.getElementById("secaoPagamentosObra");
        if (secaoAnterior) secaoAnterior.remove();

        const secao = document.createElement("section");
        secao.id = "secaoPagamentosObra";

        const titulo = document.createElement("h3");
        titulo.textContent = "Pagamentos recebidos";
        secao.appendChild(titulo);

        const botaoAdicionar = document.createElement("button");
        botaoAdicionar.type = "button";
        botaoAdicionar.textContent = "+ Registar pagamento";
        botaoAdicionar.className = "primario";

        botaoAdicionar.addEventListener("click", () => {
            mostrarFormularioPagamento(obraId);
        });

        secao.appendChild(botaoAdicionar);

        const resumo = document.createElement("div");
        resumo.id = "resumoPagamentosObra";
        resumo.textContent = "A carregar pagamentos...";
        secao.appendChild(resumo);

        const lista = document.createElement("div");
        lista.id = "listaPagamentosObra";
        lista.textContent = "A carregar histórico...";
        secao.appendChild(lista);

        detalhe.appendChild(secao);

        const { data, error } = await supabaseDados
            .from("orcafacil_obras_pagamentos")
            .select(`
            id,
            data_pagamento,
            valor,
            metodo,
            referencia,
            observacoes
        `)
            .eq("obra_id", obraId)
            .order("data_pagamento", { ascending: false });

        if (error) {
            console.error("Erro ao carregar pagamentos:", error);
            resumo.textContent = "Não foi possível carregar os pagamentos.";
            lista.textContent = error.message;
            return;
        }

        const euros = valor =>
            Number(valor || 0).toLocaleString("pt-PT", {
                style: "currency",
                currency: "EUR"
            });

        const pagamentos = data || [];

        const totalRecebido = pagamentos.reduce(
            (total, pagamento) => total + Number(pagamento.valor || 0),
            0
        );

        // Obter o valor atual do orçamento e trabalhos adicionais.
        const { data: registoObra, error: erroObra } = await supabaseDados
            .from("orcafacil_obras")
            .select("dados_atualizados, dados_origem, orcamento_id")
            .eq("id", obraId)
            .single();

        if (erroObra) {
            console.error("Erro ao consultar valor da obra:", erroObra);
            resumo.textContent = "Não foi possível calcular o valor em falta.";
            return;
        }

        let dados = registoObra.dados_atualizados;

        if (!dados || Object.keys(dados).length === 0) {
            dados = registoObra.dados_origem || {};
        }

        const itens = Array.isArray(dados.items) ? dados.items : [];

        let totalObra = itens.reduce((total, item) => {
            const base = Number(item.base ?? (
                Number(item.quantidade || 0) *
                Number(item.preco || 0)
            ));

            const iva = Number(item.iva ?? (
                base * Number(item.taxa || 0) / 100
            ));

            return total + base + iva;
        }, 0);

        // Somar os trabalhos adicionais.
        const { data: adicionais, error: erroAdicionais } = await supabaseDados
            .from("orcafacil_obras_adicionais")
            .select("dados")
            .eq("obra_id", obraId);

        if (erroAdicionais) {
            console.error("Erro ao consultar trabalhos adicionais:", erroAdicionais);
            resumo.textContent = "Não foi possível calcular o valor em falta.";
            return;
        }

        (adicionais || []).forEach(registo => {
            const item = registo.dados || {};

            const base = Number(item.base ?? (
                Number(item.quantidade || 0) *
                Number(item.preco || 0)
            ));

            const iva = Number(item.iva ?? (
                base * Number(item.taxa || 0) / 100
            ));

            totalObra += base + iva;
        });

        const valorEmFalta = totalObra - totalRecebido;
        const percentagem = totalObra > 0
            ? (totalRecebido / totalObra) * 100
            : 0;

        resumo.replaceChildren();

        const criarIndicador = (nome, valor) => {
            const cartao = document.createElement("div");
            cartao.className = "indicador-pagamento-obra";

            const legenda = document.createElement("span");
            legenda.textContent = nome;

            const montante = document.createElement("strong");
            montante.textContent = euros(valor);

            cartao.append(legenda, montante);
            resumo.appendChild(cartao);
        };

        criarIndicador("Total a receber", totalObra);
        criarIndicador("Total recebido", totalRecebido);
        criarIndicador("Valor em falta", valorEmFalta);

        const percentagemTexto = document.createElement("p");
        percentagemTexto.textContent =
            "Percentagem recebida: " + percentagem.toFixed(1) + "%";

        resumo.appendChild(percentagemTexto);

        const barraProgresso = document.createElement("div");
        barraProgresso.className = "barra-progresso-pagamento";

        const preenchimento = document.createElement("div");
        preenchimento.className = "barra-progresso-pagamento-preenchimento";

        preenchimento.style.width =
            `${Math.min(100, Math.max(0, percentagem))}%`;

        barraProgresso.appendChild(preenchimento);
        resumo.appendChild(barraProgresso);
        lista.replaceChildren();

        if (pagamentos.length === 0) {
            lista.textContent = "Ainda não existem pagamentos registados.";
            return;
        }

        pagamentos.forEach(pagamento => {
            const cartao = document.createElement("div");
            cartao.className = "cartao-pagamento-obra";

            const subtitulo = document.createElement("h4");
            subtitulo.textContent = euros(pagamento.valor);
            cartao.appendChild(subtitulo);

            const campos = [
                ["Data", pagamento.data_pagamento],
                ["Método", pagamento.metodo],
                ["Referência", pagamento.referencia],
                ["Observações", pagamento.observacoes]
            ];

            campos.forEach(([nome, valor]) => {
                if (!valor) return;

                const linha = document.createElement("p");
                linha.textContent = nome + ": " + valor;
                cartao.appendChild(linha);
            });

            const acoes = document.createElement("div");
            acoes.className = "acoes-pagamento-obra";

            const botaoEditar = document.createElement("button");
            botaoEditar.type = "button";
            botaoEditar.className = "secundario";
            botaoEditar.textContent = "Editar";

            botaoEditar.addEventListener("click", () => {
                mostrarFormularioPagamento(obraId, pagamento);
            });

            const botaoEliminar = document.createElement("button");
            botaoEliminar.type = "button";
            botaoEliminar.className = "secundario";
            botaoEliminar.textContent = "Eliminar";

            botaoEliminar.addEventListener("click", async () => {
                if (!confirm("Tens a certeza de que pretendes eliminar este pagamento?")) {
                    return;
                }

                const { error } = await supabaseDados
                    .from("orcafacil_obras_pagamentos")
                    .delete()
                    .eq("id", pagamento.id)
                    .eq("obra_id", obraId);

                if (error) {
                    console.error("Erro ao eliminar pagamento:", error);
                    mostrarMensagem("Não foi possível eliminar o pagamento: " + error.message);
                    return;
                }

                mostrarMensagem("Pagamento eliminado com sucesso.");
                await mostrarPagamentosObra(obraId);
            });

            acoes.append(botaoEditar, botaoEliminar);
            cartao.appendChild(acoes);
            lista.appendChild(cartao);
        });
    }

    function mostrarFormularioTrabalhoAdicional(obraId, secao) {
        const formularioAnterior = document.getElementById(
            "formularioTrabalhoAdicional"
        );

        if (formularioAnterior) formularioAnterior.remove();

        const formulario = document.createElement("form");
        formulario.id = "formularioTrabalhoAdicional";

        const titulo = document.createElement("h4");
        titulo.textContent = "Novo trabalho adicional";
        formulario.appendChild(titulo);

        function criarCampo(rotulo, nome, tipo, valor = "") {
            const grupo = document.createElement("div");
            const label = document.createElement("label");

            label.textContent = rotulo;

            const input = document.createElement("input");
            input.type = tipo;
            input.name = nome;
            input.value = valor;
            input.required = true;

            if (tipo === "number") {
                input.min = "0";
                input.step = "0.01";
            }

            label.appendChild(input);
            grupo.appendChild(label);

            formulario.appendChild(grupo);

            return input;
        }

        const descricao = criarCampo(
            "Descrição do trabalho",
            "descricao",
            "text"
        );

        const quantidade = criarCampo(
            "Quantidade",
            "quantidade",
            "number",
            "1"
        );

        const unidade = criarCampo(
            "Unidade",
            "unidade",
            "text",
            "un."
        );

        const preco = criarCampo(
            "Preço de venda unitário (€)",
            "preco",
            "number",
            "0"
        );

        const custo = criarCampo(
            "Custo previsto total (€)",
            "custo",
            "number",
            "0"
        );

        const grupoIVA = document.createElement("div");
        const labelIVA = document.createElement("label");

        labelIVA.textContent = "Taxa de IVA";

        const taxa = document.createElement("select");

        [23, 13, 6, 0].forEach(valor => {
            const opcao = document.createElement("option");
            opcao.value = valor;
            opcao.textContent = valor + "%";
            taxa.appendChild(opcao);
        });

        taxa.value = "23";

        labelIVA.appendChild(taxa);
        grupoIVA.appendChild(labelIVA);
        formulario.appendChild(grupoIVA);

        const resumo = document.createElement("p");
        formulario.appendChild(resumo);

        function atualizarResumo() {
            const base =
                Number(quantidade.value || 0) *
                Number(preco.value || 0);

            const iva = base * Number(taxa.value || 0) / 100;

            resumo.textContent =
                "Valor sem IVA: " + euros(base) +
                " | IVA: " + euros(iva) +
                " | Total: " + euros(base + iva);
        }

        [quantidade, preco, taxa].forEach(campo => {
            campo.addEventListener("input", atualizarResumo);
            campo.addEventListener("change", atualizarResumo);
        });

        atualizarResumo();

        const botaoGuardar = document.createElement("button");
        botaoGuardar.type = "submit";
        botaoGuardar.textContent = "Guardar trabalho";
        botaoGuardar.className = "primario";

        const botaoCancelar = document.createElement("button");
        botaoCancelar.type = "button";
        botaoCancelar.textContent = "Cancelar";
        botaoCancelar.className = "secundario";

        botaoCancelar.addEventListener("click", () => {
            formulario.remove();
        });

        formulario.append(botaoGuardar, botaoCancelar);

        formulario.addEventListener("submit", async evento => {
            evento.preventDefault();

            try {
                exigirNuvem();

                const desc = descricao.value.trim();
                const qtd = Number(quantidade.value);
                const precoUnitario = Number(preco.value);
                const custoPrevisto = Number(custo.value);
                const taxaIVA = Number(taxa.value);

                if (
                    !desc ||
                    !Number.isFinite(qtd) || qtd <= 0 ||
                    !Number.isFinite(precoUnitario) || precoUnitario < 0 ||
                    !Number.isFinite(custoPrevisto) || custoPrevisto < 0
                ) {
                    mostrarMensagem("Verifica os dados do trabalho adicional.");
                    return;
                }

                const base = Number((qtd * precoUnitario).toFixed(2));
                const iva = Number((base * taxaIVA / 100).toFixed(2));

                // Obter o próximo índice dos trabalhos adicionais.
                const { data: anteriores, error: erroIndice } =
                    await supabaseDados
                        .from("orcafacil_obras_adicionais")
                        .select("indice_orcamento")
                        .eq("obra_id", obraId)
                        .order("indice_orcamento", { ascending: false })
                        .limit(1);

                if (erroIndice) throw erroIndice;

                const indice = anteriores && anteriores.length
                    ? Number(anteriores[0].indice_orcamento) + 1
                    : 0;

                const dadosTrabalho = {
                    descricao: desc,
                    quantidade: qtd,
                    unidade: unidade.value.trim() || "un.",
                    preco: precoUnitario,
                    base: base,
                    taxa: taxaIVA,
                    iva: iva,
                    custoTotal: custoPrevisto
                };

                botaoGuardar.disabled = true;
                botaoGuardar.textContent = "A guardar...";

                const { error } = await supabaseDados
                    .from("orcafacil_obras_adicionais")
                    .insert({
                        user_id: utilizadorNuvemId,
                        obra_id: obraId,
                        indice_orcamento: indice,
                        dados: dadosTrabalho
                    });

                if (error) throw error;

                mostrarMensagem("Trabalho adicional guardado com sucesso.");

                formulario.remove();

                await mostrarTrabalhosAdicionais(obraId);

            } catch (erro) {
                console.error("Erro ao guardar trabalho adicional:", erro);

                mostrarMensagem(
                    "Não foi possível guardar o trabalho: " + erro.message
                );

                botaoGuardar.disabled = false;
                botaoGuardar.textContent = "Guardar trabalho";
            }
        });

        secao.appendChild(formulario);
    }


    async function mostrarTrabalhosAdicionais(obraId) {
        const detalhe = document.getElementById("detalheObra");

        if (!detalhe) return;

        const secaoAnterior = document.getElementById(
            "secaoTrabalhosAdicionais"
        );

        if (secaoAnterior) {
            secaoAnterior.remove();
        }

        const { data, error } = await supabaseDados
            .from("orcafacil_obras_adicionais")
            .select("id, dados, created_at")
            .eq("obra_id", obraId)
            .order("created_at", { ascending: true });

        if (error) {
            console.error("Erro ao carregar trabalhos adicionais:", error);
            mostrarMensagem("Não foi possível carregar os trabalhos adicionais.");
            return;
        }

        const secao = document.createElement("section");
        secao.id = "secaoTrabalhosAdicionais";

        const titulo = document.createElement("h3");
        titulo.textContent = "Trabalhos adicionais";
        secao.appendChild(titulo);

        const botaoAdicionar = document.createElement("button");
        botaoAdicionar.type = "button";
        botaoAdicionar.textContent = "+ Adicionar trabalho";
        botaoAdicionar.title = "Adiciona uma nova linha ao orçamento, com descrição, quantidade, unidade e preço unitário.";
        botaoAdicionar.className = "primario";

        botaoAdicionar.addEventListener("click", () => {
            mostrarFormularioTrabalhoAdicional(obraId, secao);
        });

        secao.appendChild(botaoAdicionar);

        if (!data || data.length === 0) {
            const aviso = document.createElement("p");
            aviso.textContent = "Ainda não existem trabalhos adicionais.";
            secao.appendChild(aviso);
        } else {
            const tabela = document.createElement("table");
            tabela.className = "tabela-trabalhos-obra";

            const cabecalho = document.createElement("thead");
            const linhaCabecalho = document.createElement("tr");

            [
                "Descrição",
                "Quantidade",
                "Preço unitário",
                "Valor s/ IVA",
                "IVA",
                "Total c/ IVA",
                "Custo previsto"
            ].forEach(texto => {
                const th = document.createElement("th");
                th.textContent = texto;
                linhaCabecalho.appendChild(th);
            });

            cabecalho.appendChild(linhaCabecalho);
            tabela.appendChild(cabecalho);

            const corpo = document.createElement("tbody");

            const formatarEuros = valor =>
                Number(valor || 0).toLocaleString("pt-PT", {
                    style: "currency",
                    currency: "EUR"
                });

            data.forEach(registo => {
                const item = registo.dados || {};
                const linha = document.createElement("tr");

                const base = Number(item.base ?? (
                    Number(item.quantidade || 0) *
                    Number(item.preco || 0)
                ));

                const iva = Number(item.iva ?? (
                    base * Number(item.taxa || 0) / 100
                ));

                const total = base + iva;

                const valores = [
                    item.descricao || "",
                    (item.quantidade || 0) + " " + (item.unidade || "un."),
                    formatarEuros(item.preco),
                    formatarEuros(base),
                    (item.taxa || 0) + "%",
                    formatarEuros(total),
                    formatarEuros(item.custoTotal)
                ];

                valores.forEach(valor => {
                    const td = document.createElement("td");
                    td.textContent = String(valor);
                    linha.appendChild(td);
                });

                corpo.appendChild(linha);
            });

            tabela.appendChild(corpo);
            secao.appendChild(tabela);
        }

        detalhe.appendChild(secao);
    }


    function mostrarFormularioCusto(obraId, custoExistente = null) {
        const secao = document.getElementById("secaoCustosObra");
        if (!secao) return;

        const formularioAnterior = document.getElementById("formularioCustoObra");
        if (formularioAnterior) formularioAnterior.remove();

        const formulario = document.createElement("form");
        formulario.id = "formularioCustoObra";

        const emEdicao = custoExistente !== null;

        const titulo = document.createElement("h4");
        titulo.textContent = emEdicao ? "Editar custo" : "Novo custo";
        formulario.appendChild(titulo);

        function criarCampo(rotulo, tipo, nome, valor = "") {
            const grupo = document.createElement("div");
            const label = document.createElement("label");
            label.textContent = rotulo;

            const input = document.createElement("input");
            input.type = tipo;
            input.name = nome;
            input.value = valor ?? "";
            input.required = ["descricao", "quantidade", "custo_unitario"].includes(nome);

            label.appendChild(input);
            grupo.appendChild(label);

            return { grupo, input };
        }

        const categoriaGrupo = document.createElement("div");
        const categoriaLabel = document.createElement("label");
        categoriaLabel.textContent = "Categoria";

        const categoria = document.createElement("select");
        categoria.name = "categoria";

        [
            "Material",
            "Mão de obra",
            "Subempreitada",
            "Outra despesa"
        ].forEach(valor => {
            const opcao = document.createElement("option");
            opcao.value = valor;
            opcao.textContent = valor;
            categoria.appendChild(opcao);
        });

        categoria.value = custoExistente?.categoria || "Material";
        categoriaLabel.appendChild(categoria);
        categoriaGrupo.appendChild(categoriaLabel);
        formulario.appendChild(categoriaGrupo);

        const descricao = criarCampo(
            "Descrição",
            "text",
            "descricao",
            custoExistente?.descricao
        );

        const fornecedor = criarCampo(
            "Fornecedor",
            "text",
            "fornecedor",
            custoExistente?.fornecedor
        );

        const hoje = new Date(
            Date.now() - new Date().getTimezoneOffset() * 60000
        ).toISOString().slice(0, 10);

        const data = criarCampo(
            "Data",
            "date",
            "data_custo",
            custoExistente?.data_custo || hoje
        );

        const quantidade = criarCampo(
            "Quantidade",
            "number",
            "quantidade",
            custoExistente?.quantidade ?? "1"
        );

        const unidade = criarCampo(
            "Unidade",
            "text",
            "unidade",
            custoExistente?.unidade || "un."
        );

        const custoUnitario = criarCampo(
            "Custo unitário (€)",
            "number",
            "custo_unitario",
            custoExistente?.custo_unitario ?? "0"
        );

        const observacoes = criarCampo(
            "Observações",
            "text",
            "observacoes",
            custoExistente?.observacoes
        );

        quantidade.input.min = "0.001";
        quantidade.input.step = "0.001";
        custoUnitario.input.min = "0";
        custoUnitario.input.step = "0.01";

        [
            descricao,
            fornecedor,
            data,
            quantidade,
            unidade,
            custoUnitario,
            observacoes
        ].forEach(campo => formulario.appendChild(campo.grupo));

        const total = document.createElement("p");
        formulario.appendChild(total);

        function atualizarTotal() {
            const valor =
                Number(quantidade.input.value || 0) *
                Number(custoUnitario.input.value || 0);

            total.textContent = "Valor total: " +
                valor.toLocaleString("pt-PT", {
                    style: "currency",
                    currency: "EUR"
                });
        }

        quantidade.input.addEventListener("input", atualizarTotal);
        custoUnitario.input.addEventListener("input", atualizarTotal);
        atualizarTotal();

        const botaoGuardar = document.createElement("button");
        botaoGuardar.type = "submit";
        botaoGuardar.textContent = emEdicao ? "Guardar alterações" : "Guardar custo";

        const botaoCancelar = document.createElement("button");
        botaoCancelar.type = "button";
        botaoCancelar.textContent = "Cancelar";
        botaoCancelar.className = "secundario";
        botaoCancelar.addEventListener("click", () => formulario.remove());

        formulario.append(botaoGuardar, botaoCancelar);

        formulario.addEventListener("submit", async evento => {
            evento.preventDefault();

            exigirNuvem();

            const qtd = Number(quantidade.input.value);
            const custo = Number(custoUnitario.input.value);
            const desc = descricao.input.value.trim();

            if (!desc || !Number.isFinite(qtd) || qtd <= 0 ||
                !Number.isFinite(custo) || custo < 0 || !data.input.value) {
                mostrarMensagem("Verifica a descrição, data, quantidade e custo unitário.");
                return;
            }

            const dadosCusto = {
                categoria: categoria.value,
                descricao: desc,
                fornecedor: fornecedor.input.value.trim() || null,
                data_custo: data.input.value,
                quantidade: qtd,
                unidade: unidade.input.value.trim() || "un.",
                custo_unitario: custo,
                valor_total: Number((qtd * custo).toFixed(2)),
                observacoes: observacoes.input.value.trim() || null
            };

            botaoGuardar.disabled = true;
            botaoGuardar.textContent = "A guardar...";

            let resultado;

            if (emEdicao) {
                resultado = await supabaseDados
                    .from("orcafacil_obras_custos")
                    .update(dadosCusto)
                    .eq("id", custoExistente.id)
                    .eq("obra_id", obraId);
            } else {
                resultado = await supabaseDados
                    .from("orcafacil_obras_custos")
                    .insert({
                        ...dadosCusto,
                        user_id: utilizadorNuvemId,
                        obra_id: obraId
                    });
            }

            if (resultado.error) {
                console.error("Erro ao guardar custo:", resultado.error);
                mostrarMensagem(
                    "Não foi possível guardar o custo: " +
                    resultado.error.message
                );
                botaoGuardar.disabled = false;
                botaoGuardar.textContent = emEdicao
                    ? "Guardar alterações"
                    : "Guardar custo";
                return;
            }

            mostrarMensagem(
                emEdicao
                    ? "Custo atualizado com sucesso."
                    : "Custo registado com sucesso."
            );

            await mostrarCustosReaisObra(obraId);
        });

        const botaoAdicionar = secao.querySelector("button.primario");

        if (botaoAdicionar) {
            botaoAdicionar.insertAdjacentElement("afterend", formulario);
        } else {
            secao.appendChild(formulario);
        }
    }

    async function mostrarHistorico() {
        const secao = campo("historicoOrcamentos");
        const lista = campo("listaOrcamentos");

        const historico = obterHistorico();

        secao.hidden = false;
        lista.innerHTML = "";

        if (historico.length === 0) {
            lista.textContent =
                "Ainda não existem orçamentos guardados.";
            return;
        }

        historico.sort((a, b) => {
            const comparacaoData =
                String(b.data || "").localeCompare(
                    String(a.data || "")
                );

            if (comparacaoData !== 0) {
                return comparacaoData;
            }

            return String(b.numero || "").localeCompare(
                String(a.numero || "")
            );
        });

        // Consultar as aprovações associadas aos orçamentos.

        let aprovacoesPorOrcamento = new Map();

        try {

            const ids = historico
                .map(orcamento => orcamento.id)
                .filter(Boolean);

            if (ids.length > 0) {

                const { data, error } = await supabaseDados
                    .from("orcafacil_aprovacoes")
                    .select(`
                orcamento_id,
                estado,
                mensagem_cliente,
                respondido_at,
                created_at,
                expires_at,
                revoked_at
            `)
                    .in("orcamento_id", ids)
                    .order("created_at", { ascending: false });

                if (error) throw error;

                // Guardar apenas a aprovação mais recente de cada orçamento.
                (data || []).forEach(aprovacao => {

                    if (!aprovacoesPorOrcamento.has(aprovacao.orcamento_id)) {
                        aprovacoesPorOrcamento.set(
                            aprovacao.orcamento_id,
                            aprovacao
                        );
                    }

                });
            }

        } catch (erro) {

            console.error("Erro ao consultar aprovações:", erro);

        }
        historico.forEach(orcamento => {

            const elemento = document.createElement("div");
            elemento.className = "item-historico";

            const titulo = document.createElement("h3");
            titulo.textContent =
                orcamento.numero || "Sem número";

            const cliente = document.createElement("p");
            cliente.textContent =
                "Cliente: " + (orcamento.cliente || "-");

            const data = document.createElement("p");
            data.textContent =
                "Data: " + (orcamento.data || "-");
            const estado = document.createElement("p");
            estado.textContent =
                "Estado: " + (orcamento.estado || "Pendente");

            const seguimento = orcamento.seguimento;

            const informacaoSeguimento = document.createElement("p");

            if (seguimento) {

                const hoje = new Date();

                const hojeFormatado =
                    hoje.getFullYear() + "-" +
                    String(hoje.getMonth() + 1).padStart(2, "0") + "-" +
                    String(hoje.getDate()).padStart(2, "0");

                const dataPrevista = seguimento.dataSeguimento;

                const dataFormatada = dataPrevista
                    ? new Date(dataPrevista + "T00:00:00")
                        .toLocaleDateString("pt-PT")
                    : "Data não definida";

                if (seguimento.estado === "Pendente") {

                    if (dataPrevista < hojeFormatado) {
                        informacaoSeguimento.textContent =
                            "Seguimento em atraso — previsto para " + dataFormatada;

                    } else if (dataPrevista === hojeFormatado) {
                        informacaoSeguimento.textContent =
                            "Seguimento devido hoje.";

                    } else {
                        informacaoSeguimento.textContent =
                            "Seguimento pendente — previsto para " + dataFormatada;
                    }

                } else {
                    informacaoSeguimento.textContent =
                        "Seguimento: " + seguimento.estado;

                    if (seguimento.estado === "Concluído") {

                        if (seguimento.resposta) {
                            const respostaCliente = document.createElement("p");

                            respostaCliente.textContent =
                                "Resposta do cliente: " + seguimento.resposta;

                            elemento.append(respostaCliente);
                        }

                        if (seguimento.dataResposta) {
                            const dataRespostaSeguimento =
                                document.createElement("p");

                            dataRespostaSeguimento.textContent =
                                "Data da resposta: " +
                                new Date(seguimento.dataResposta)
                                    .toLocaleString("pt-PT");

                            elemento.append(dataRespostaSeguimento);
                        }
                    }
                }

            }

            const aprovacao = aprovacoesPorOrcamento.get(
                orcamento.id
            );

            const estadoAprovacao = document.createElement("p");

            if (!aprovacao) {

                estadoAprovacao.textContent =
                    "Aprovação: Ainda não foi criado um link.";

            } else if (aprovacao.revoked_at) {

                estadoAprovacao.textContent =
                    "Aprovação: Link revogado.";

            } else if (
                aprovacao.estado === "Pendente" &&
                new Date(aprovacao.expires_at) <= new Date()
            ) {

                estadoAprovacao.textContent =
                    "Aprovação: Link expirado.";

            } else if (aprovacao.estado === "Pendente") {

                estadoAprovacao.textContent =
                    "Aprovação: Link ativo — aguarda resposta do cliente.";

            } else {

                estadoAprovacao.textContent =
                    "Aprovação: " + aprovacao.estado;

            }

            if (aprovacao && aprovacao.mensagem_cliente) {

                const mensagemAprovacao = document.createElement("p");

                mensagemAprovacao.textContent =
                    "Mensagem do cliente: " + aprovacao.mensagem_cliente;

                elemento.append(mensagemAprovacao);
            }

            if (aprovacao && aprovacao.respondido_at) {

                const dataResposta = document.createElement("p");

                dataResposta.textContent =
                    "Respondido em: " +
                    new Date(aprovacao.respondido_at).toLocaleString("pt-PT");

                elemento.append(dataResposta);
            }

            const total = (orcamento.items || []).reduce(
                (soma, item) => {

                    const base =
                        Number(item.quantidade || 0) *
                        Number(item.preco || 0);

                    return soma +
                        base +
                        base * Number(item.taxa || 0) / 100;
                },
                0
            );

            const valor = document.createElement("p");
            valor.textContent = "Total: " + euros(total);

            const botoes = document.createElement("div");
            botoes.className = "acoes";

            const abrir = document.createElement("button");
            abrir.type = "button";
            abrir.className = "secundario";
            abrir.textContent = "Abrir / Editar";
            abrir.dataset.acao = "abrir";
            abrir.dataset.id = orcamento.id;

            const duplicar = document.createElement("button");
            duplicar.type = "button";
            duplicar.className = "secundario";
            duplicar.textContent = "Duplicar";
            duplicar.dataset.acao = "duplicar";
            duplicar.dataset.id = orcamento.id;

            const aprovar = document.createElement("button");
            aprovar.type = "button";
            aprovar.className = "secundario";
            aprovar.textContent = "Criar link de aprovação";
            aprovar.dataset.acao = "aprovar";
            aprovar.dataset.id = orcamento.id;

            const revogar = document.createElement("button");
            revogar.type = "button";
            revogar.className = "remover";
            revogar.textContent = "Revogar link";
            revogar.dataset.acao = "revogar";
            revogar.dataset.id = orcamento.id;

            revogar.hidden = !aprovacao ||
                aprovacao.estado !== "Pendente" ||
                Boolean(aprovacao.revoked_at) ||
                new Date(aprovacao.expires_at) <= new Date();


            const responder = document.createElement("button");
            responder.type = "button";
            responder.className = "principal";
            responder.textContent = "Registar resposta ao cliente";
            responder.dataset.acao = "responder";
            responder.dataset.id = orcamento.id;

            responder.hidden = !seguimento ||
                seguimento.estado !== "Pendente";


            const eliminar = document.createElement("button");
            eliminar.type = "button";
            eliminar.className = "remover";
            eliminar.textContent = "Eliminar";
            eliminar.dataset.acao = "eliminar";
            eliminar.dataset.id = orcamento.id;

            botoes.append(
                abrir,
                duplicar,
                aprovar,
                revogar
            );


            if (orcamento.estado === "Aceite") {
                const criarObra = document.createElement("button");

                criarObra.type = "button";
                criarObra.className = "secundario";
                criarObra.textContent = "Criar obra";
                criarObra.dataset.acao = "criar-obra";
                criarObra.dataset.id = orcamento.id;

                botoes.append(criarObra);
            }


            if (!responder.hidden) {
                botoes.append(responder);
            }

            botoes.append(eliminar);


            elemento.append(
                titulo,
                cliente,
                data,
                estado
            );

            if (seguimento) {
                elemento.append(informacaoSeguimento);
            }

            elemento.append(
                estadoAprovacao,
                valor,
                botoes
            );


            lista.append(elemento);
        });
    }

    setInterval(() => {
        const secao = campo("historicoOrcamentos");

        if (secao && !secao.hidden) {
            mostrarHistorico();
        }
    }, 30000);


    // ==========================================
    // CÓPIAS DE SEGURANÇA
    // ==========================================

    function exportarBackup() {
        try {
            const dados = {};

            CHAVES_BACKUP.forEach(chave => {
                dados[chave] = localStorage.getItem(chave);
            });

            const backup = {
                versao: 1,
                dataCriacao: new Date().toISOString(),
                dados
            };

            const ficheiro = new Blob(
                [JSON.stringify(backup, null, 2)],
                { type: "application/json" }
            );

            const url = URL.createObjectURL(ficheiro);
            const link = document.createElement("a");

            link.href = url;
            link.download =
                "orcafacil-backup-" +
                new Date().toISOString().slice(0, 10) +
                ".json";

            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);

            URL.revokeObjectURL(url);

            alert(
                "Cópia de segurança criada com sucesso!"
            );

        } catch (erro) {
            console.error(erro);

            alert(
                "Não foi possível criar a cópia de segurança."
            );
        }
    }

    async function importarBackupNaNuvem(dadosBackup) {
        exigirNuvem();

        const perfil = dadosBackup[CHAVE_PROFISSIONAL]
            ? JSON.parse(dadosBackup[CHAVE_PROFISSIONAL])
            : {};

        const rascunho = dadosBackup[CHAVE_RASCUNHO]
            ? JSON.parse(dadosBackup[CHAVE_RASCUNHO])
            : null;

        const historico = dadosBackup[CHAVE_HISTORICO]
            ? JSON.parse(dadosBackup[CHAVE_HISTORICO])
            : [];

        const contadores = dadosBackup[CHAVE_CONTADOR]
            ? JSON.parse(dadosBackup[CHAVE_CONTADOR])
            : {};

        if (
            !Array.isArray(historico) ||
            !contadores ||
            typeof contadores !== "object"
        ) {
            throw new Error(
                "Os dados do histórico ou dos contadores não são válidos."
            );
        }

        const { error: erroPerfil } = await supabaseDados
            .from("orcafacil_perfis")
            .upsert({
                user_id: utilizadorNuvemId,
                dados: perfil
            });

        if (erroPerfil) {
            throw new Error(
                "Erro ao importar o perfil: " +
                erroPerfil.message
            );
        }

        if (rascunho) {
            const { error } = await supabaseDados
                .from("orcafacil_rascunhos")
                .upsert({
                    user_id: utilizadorNuvemId,
                    dados: rascunho
                });

            if (error) {
                throw new Error(
                    "Erro ao importar o rascunho: " +
                    error.message
                );
            }
        }

        const registosContador = Object.entries(contadores)
            .map(([ano, ultimo_numero]) => ({
                user_id: utilizadorNuvemId,
                ano: Number(ano),
                ultimo_numero: Number(ultimo_numero)
            }))
            .filter(item =>
                Number.isInteger(item.ano) &&
                Number.isInteger(item.ultimo_numero) &&
                item.ultimo_numero >= 0
            );

        // IMPORTAR CONTADORES
        if (registosContador.length) {
            const { error } = await supabaseDados
                .from("orcafacil_contadores")
                .upsert(registosContador, {
                    onConflict: "user_id,ano"
                });

            if (error) {
                throw new Error(
                    "Erro ao importar os contadores: " +
                    error.message
                );
            }
        }


        // IMPORTAR CLIENTES
        const clientes = dadosBackup[CHAVE_CLIENTES]
            ? JSON.parse(dadosBackup[CHAVE_CLIENTES])
            : [];

        if (!Array.isArray(clientes)) {
            throw new Error(
                "A lista de clientes da cópia não é válida."
            );
        }

        if (clientes.length) {
            // Consultar os clientes que já existem na conta.
            const { data: clientesExistentes, error: erroClientes } =
                await supabaseDados
                    .from("orcafacil_clientes")
                    .select("nome,nif,telefone,email,morada")
                    .eq("user_id", utilizadorNuvemId);

            if (erroClientes) {
                throw new Error(
                    "Erro ao consultar os clientes existentes: " +
                    erroClientes.message
                );
            }

            // Normalizar texto para comparar os campos.
            const normalizar = valor =>
                String(valor || "")
                    .trim()
                    .toLowerCase();

            const normalizarNif = valor =>
                String(valor || "")
                    .replace(/\s/g, "")
                    .toUpperCase();

            const clientesParaComparar = [...(clientesExistentes || [])];

            const novosClientes = [];

            for (const cliente of clientes) {
                if (!cliente || !cliente.nome) continue;

                const nif = normalizarNif(cliente.nif);

                const duplicado = clientesParaComparar.some(existente => {
                    const nifExistente = normalizarNif(existente.nif);

                    // Se ambos tiverem NIF, comparar pelo NIF.
                    if (nif && nifExistente) {
                        return nif === nifExistente;
                    }

                    // Sem NIF, comparar os restantes dados.
                    return (
                        normalizar(cliente.nome) === normalizar(existente.nome) &&
                        normalizar(cliente.email) === normalizar(existente.email) &&
                        normalizar(cliente.telefone) === normalizar(existente.telefone) &&
                        normalizar(cliente.morada) === normalizar(existente.morada)
                    );
                });

                if (!duplicado) {
                    novosClientes.push(cliente);

                    // Impede também duplicados dentro do próprio ficheiro.
                    clientesParaComparar.push(cliente);
                }
            }

            if (novosClientes.length) {
                const registosClientes = novosClientes.map(cliente => ({
                    user_id: utilizadorNuvemId,
                    nome: cliente.nome,
                    nif: cliente.nif || "",
                    telefone: cliente.telefone || "",
                    email: cliente.email || "",
                    morada: cliente.morada || ""
                }));

                const { error } = await supabaseDados
                    .from("orcafacil_clientes")
                    .insert(registosClientes);

                if (error) {
                    throw new Error(
                        "Erro ao importar clientes: " +
                        error.message
                    );
                }
            }

            console.log(
                "Clientes importados:",
                novosClientes.length
            );
        }


        // Os orçamentos são adicionados ou atualizados por número.
        // Os restantes orçamentos existentes não são apagados.

        for (const orcamento of historico) {
            if (!orcamento || !orcamento.numero) continue;

            const { error } = await supabaseDados
                .from("orcafacil_orcamentos")
                .upsert({
                    user_id: utilizadorNuvemId,
                    numero: orcamento.numero,
                    dados: orcamento
                }, {
                    onConflict: "user_id,numero"
                });

            if (error) {
                throw new Error(
                    "Erro ao importar o orçamento " +
                    orcamento.numero + ": " +
                    error.message
                );
            }
        }
    }

    async function importarBackup(ficheiro) {
        if (!ficheiro) return;

        try {
            const texto = await ficheiro.text();
            const backup = JSON.parse(texto);

            if (
                backup.versao !== 1 ||
                !backup.dados ||
                typeof backup.dados !== "object"
            ) {
                throw new Error(
                    "Formato de cópia inválido."
                );
            }

            const valido = CHAVES_BACKUP.every(chave =>
                Object.prototype.hasOwnProperty.call(
                    backup.dados,
                    chave
                )
            );

            if (!valido) {
                throw new Error(
                    "Faltam dados na cópia de segurança."
                );
            }

            const confirmar = confirm(
                "Os dados profissionais e o rascunho serão substituídos. " +
                "Os orçamentos do ficheiro serão adicionados ou atualizados " +
                "na nuvem; os restantes orçamentos existentes não serão " +
                "eliminados. Queres continuar?"
            );

            if (!confirmar) return;

            await importarBackupNaNuvem(backup.dados);

            CHAVES_BACKUP.forEach(chave => {

                const valor = backup.dados[chave];

                if (valor === null) {
                    localStorage.removeItem(chave);

                } else if (typeof valor === "string") {
                    localStorage.setItem(chave, valor);

                } else {
                    throw new Error(
                        "Dados inválidos no ficheiro de cópia."
                    );
                }
            });

            alert(
                "Cópia de segurança importada para a tua conta. " +
                "A página vai ser atualizada."
            );

            location.reload();

        } catch (erro) {
            console.error(erro);

            alert(
                "Não foi possível importar a cópia de segurança: " +
                erro.message
            );

        } finally {
            campo("ficheiroBackup").value = "";
        }
    }

    // ==========================================
    // PDF
    // ==========================================

    function escreverTextoPDF(
        doc,
        texto,
        x,
        y,
        largura = 174
    ) {
        const partes = doc.splitTextToSize(
            String(texto || ""),
            largura
        );

        const altura = partes.length * 5;

        if (y + altura > 275) {
            doc.addPage();
            y = 20;
        }

        doc.text(partes, x, y);

        return y + altura;
    }
    async function gerarPDF(descarregar = true) {

        if (!window.jspdf || !window.jspdf.jsPDF) {
            mostrarMensagem(
                "Biblioteca PDF não carregada. Atualiza a página."
            );

            console.error("jsPDF não está disponível.");
            return;
        }

        try {
            const d = dadosOrcamento();
            const logotipo = await obterLogotipo();

            const doc = new window.jspdf.jsPDF({
                orientation: "portrait",
                unit: "mm",
                format: "a4"
            });

            const azul = [36, 86, 179];
            const azulClaro = [235, 242, 252];
            const cinza = [90, 100, 115];
            const escuro = [35, 45, 60];

            const margem = 18;
            const largura = 174;

            let y = 20;

            // CABEÇALHO

            doc.setFillColor(...azul);
            doc.rect(0, 0, 210, 43, "F");

            doc.setDrawColor(255, 255, 255);
            doc.setLineWidth(0.5);

            doc.roundedRect(
                18, 10, 25, 23, 2, 2, "S"
            );

            if (logotipo) {
                const propriedades =
                    doc.getImageProperties(logotipo);

                const proporcao = Math.min(
                    22 / propriedades.width,
                    20 / propriedades.height
                );

                const larguraImagem =
                    propriedades.width * proporcao;

                const alturaImagem =
                    propriedades.height * proporcao;

                const xImagem =
                    18 + (25 - larguraImagem) / 2;

                const yImagem =
                    10 + (23 - alturaImagem) / 2;

                const formato =
                    logotipo.startsWith("data:image/png")
                        ? "PNG"
                        : "JPEG";

                doc.addImage(
                    logotipo,
                    formato,
                    xImagem,
                    yImagem,
                    larguraImagem,
                    alturaImagem
                );

            } else {
                doc.setFont("helvetica", "bold");
                doc.setFontSize(8);
                doc.setTextColor(255, 255, 255);

                doc.text(
                    "LOGÓTIPO",
                    30.5,
                    23,
                    { align: "center" }
                );
            }

            doc.setFontSize(21);
            doc.setFont("helvetica", "bold");
            doc.setTextColor(255, 255, 255);

            doc.text("ORÇAMENTO", 52, 19);

            doc.setFontSize(9);
            doc.setFont("helvetica", "normal");

            doc.text("PROPOSTA COMERCIAL", 52, 27);

            doc.setFontSize(10);

            doc.text(
                "N.º " + d.numero,
                192,
                19,
                { align: "right" }
            );

            y = 55;

            // PRESTADOR E CLIENTE

            doc.setFont("helvetica", "bold");
            doc.setFontSize(10);
            doc.setTextColor(...azul);

            doc.text(
                "PRESTADOR DE SERVIÇOS",
                margem,
                y
            );

            doc.text("CLIENTE", 112, y);

            y += 8;

            doc.setFont("helvetica", "bold");
            doc.setFontSize(10);
            doc.setTextColor(...escuro);

            doc.text(d.empresa || "-", margem, y);
            doc.text(d.cliente || "-", 112, y);

            y += 6;

            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            doc.setTextColor(...cinza);

            let yEmpresa = y;
            let yCliente = y;

            if (d.nif) {
                yEmpresa = escreverTextoPDF(
                    doc,
                    "NIF: " + d.nif,
                    margem,
                    yEmpresa,
                    80
                );
            }

            if (d.contacto) {
                yEmpresa = escreverTextoPDF(
                    doc,
                    "Contacto: " + d.contacto,
                    margem,
                    yEmpresa,
                    80
                );
            }
            if (d.moradaEmpresa) {
                yEmpresa = escreverTextoPDF(
                    doc,
                    "Morada: " + d.moradaEmpresa,
                    margem,
                    yEmpresa,
                    80
                );
            }

            if (d.moradaObra) {
                yCliente = escreverTextoPDF(
                    doc,
                    "Local da obra: " + d.moradaObra,
                    112,
                    yCliente,
                    80
                );
            }

            y = Math.max(yEmpresa, yCliente) + 8;
            // DATA E VALIDADE

            doc.setFillColor(...azulClaro);

            doc.roundedRect(
                margem,
                y - 5,
                largura,
                17,
                2,
                2,
                "F"
            );

            doc.setFont("helvetica", "bold");
            doc.setFontSize(9);
            doc.setTextColor(...azul);

            doc.text("DATA", margem + 5, y + 1);
            doc.text(
                "VALIDADE DA PROPOSTA",
                100,
                y + 1
            );

            doc.setFont("helvetica", "normal");
            doc.setTextColor(...escuro);

            doc.text(d.data || "-", margem + 5, y + 7);
            doc.text(d.validade || "-", 100, y + 7);

            y += 25;

            // TÍTULO DOS TRABALHOS

            doc.setFont("helvetica", "bold");
            doc.setFontSize(11);
            doc.setTextColor(...azul);

            doc.text(
                "TRABALHOS E MATERIAIS",
                margem,
                y
            );

            y += 7;

            // CABEÇALHO DA TABELA

            function cabecalhoTabela() {
                doc.setFillColor(...azul);

                doc.rect(
                    margem,
                    y - 5,
                    largura,
                    10,
                    "F"
                );

                doc.setFont("helvetica", "bold");
                doc.setFontSize(8);
                doc.setTextColor(255, 255, 255);

                doc.text("DESCRIÇÃO", 21, y + 1);


                doc.text(
                    "QTD.",
                    91,
                    y + 1,
                    { align: "right" }
                );

                doc.text(
                    "UN.",
                    111,
                    y + 1,
                    { align: "right" }
                );

                doc.text(
                    "PREÇO UNIT.",
                    143,
                    y + 1,
                    { align: "right" }
                );

                doc.text(
                    "IVA",
                    166,
                    y + 1,
                    { align: "right" }
                );

                doc.text(
                    "TOTAL",
                    190,
                    y + 1,
                    { align: "right" }
                );


                y += 11;
            }

            cabecalhoTabela();

            // LINHAS DOS TRABALHOS

            d.items.forEach((item, indice) => {

                const descricao = doc.splitTextToSize(
                    item.descricao,
                    65
                );

                const altura = Math.max(
                    9,
                    descricao.length * 4.5
                );

                if (y + altura > 260) {
                    doc.addPage();
                    y = 20;
                    cabecalhoTabela();
                }

                if (indice % 2 === 0) {
                    doc.setFillColor(248, 250, 253);

                    doc.rect(
                        margem,
                        y - 5,
                        largura,
                        altura + 2,
                        "F"
                    );
                }

                doc.setFont("helvetica", "normal");
                doc.setFontSize(8);
                doc.setTextColor(...escuro);

                doc.text(descricao, 21, y);

                doc.text(
                    String(item.quantidade),
                    91,
                    y,
                    { align: "right" }
                );

                doc.text(
                    item.unidade || "un.",
                    111,
                    y,
                    { align: "right" }
                );

                doc.text(
                    euros(item.preco),
                    143,
                    y,
                    { align: "right" }
                );

                doc.text(
                    Number(item.taxa).toLocaleString("pt-PT") + "%",
                    166,
                    y,
                    { align: "right" }
                );

                doc.text(
                    euros(item.base),
                    190,
                    y,
                    { align: "right" }
                );

                y += altura + 3;

                doc.setDrawColor(225, 231, 240);

                doc.line(
                    margem,
                    y - 2,
                    192,
                    y - 2
                );
            });
            // TOTAIS

            const subtotal = d.items.reduce(
                (soma, item) => soma + item.base,
                0
            );

            const ivaTotal = d.items.reduce(
                (soma, item) => soma + item.iva,
                0
            );

            const total = subtotal + ivaTotal;

            if (y + 48 > 270) {
                doc.addPage();
                y = 25;
            }

            y += 8;

            doc.setFont("helvetica", "normal");
            doc.setFontSize(9);
            doc.setTextColor(...escuro);

            doc.text("Subtotal:", 135, y);

            doc.text(
                euros(subtotal),
                190,
                y,
                { align: "right" }
            );

            y += 7;

            doc.text("IVA total:", 135, y);

            doc.text(
                euros(ivaTotal),
                190,
                y,
                { align: "right" }
            );

            y += 7;

            // TOTAL DESTACADO

            doc.setFillColor(...azulClaro);

            doc.roundedRect(
                112,
                y - 5,
                80,
                18,
                2,
                2,
                "F"
            );

            doc.setFont("helvetica", "bold");
            doc.setFontSize(11);
            doc.setTextColor(...azul);

            doc.text("TOTAL", 117, y + 5);

            doc.setFontSize(12);

            doc.text(
                euros(total),
                187,
                y + 5,
                { align: "right" }
            );

            y += 25;

            // CONDIÇÕES E OBSERVAÇÕES

            if (d.notas) {
                if (y + 30 > 270) {
                    doc.addPage();
                    y = 25;
                }

                doc.setFont("helvetica", "bold");
                doc.setFontSize(10);
                doc.setTextColor(...azul);

                doc.text(
                    "CONDIÇÕES E OBSERVAÇÕES",
                    margem,
                    y
                );

                y += 7;

                doc.setFont("helvetica", "normal");
                doc.setFontSize(9);
                doc.setTextColor(...escuro);

                y = escreverTextoPDF(
                    doc,
                    d.notas,
                    margem,
                    y,
                    largura
                );

                y += 12;
            }

            // ASSINATURAS


            // ACEITAÇÃO E ASSINATURAS

            if (y + 55 > 270) {
                doc.addPage();
                y = 25;
            }

            doc.setFont("helvetica", "bold");
            doc.setFontSize(10);
            doc.setTextColor(...azul);

            doc.text(
                "ACEITAÇÃO DO ORÇAMENTO",
                margem,
                y
            );

            y += 7;

            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            doc.setTextColor(...escuro);

            y = escreverTextoPDF(
                doc,
                "Declaro que aceito o presente orçamento e as condições e observações nele indicadas.",
                margem,
                y,
                largura
            );

            y += 10;

            doc.setDrawColor(160, 170, 185);
            doc.setLineWidth(0.3);

            // ASSINATURA DO PROFISSIONAL

            doc.line(
                margem,
                y + 12,
                85,
                y + 12
            );

            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            doc.setTextColor(...cinza);

            doc.text(
                "Assinatura do profissional",
                margem,
                y + 18
            );

            // ASSINATURA DO CLIENTE

            doc.line(
                125,
                y + 12,
                192,
                y + 12
            );

            doc.text(
                "Assinatura do cliente",
                125,
                y + 18
            );

            doc.text(
                "Nome: " + (d.cliente || "-"),
                125,
                y + 24
            );

            doc.text(
                "Data de aceitação: ____ / ____ / ______",
                125,
                y + 30
            );

            // RODAPÉ E PAGINAÇÃO

            const paginas = doc.getNumberOfPages();

            for (let pagina = 1; pagina <= paginas; pagina++) {
                doc.setPage(pagina);

                doc.setDrawColor(220, 225, 232);

                doc.line(18, 282, 192, 282);

                doc.setFont("helvetica", "normal");
                doc.setFontSize(7);
                doc.setTextColor(...cinza);

                doc.text(
                    "OrçaFácil | Proposta comercial — não constitui fatura",
                    18,
                    288
                );

                doc.text(
                    "Página " + pagina + " de " + paginas,
                    192,
                    288,
                    { align: "right" }
                );
            }

            // DESCARREGAR PDF

            const nomeSeguro = d.numero.replace(
                /[^a-zA-Z0-9_-]/g,
                "_"
            );

            if (descarregar) {
                doc.save(
                    "Orcamento_" +
                    (nomeSeguro || "novo") +
                    ".pdf"
                );
            }

            mostrarMensagem(
                "PDF profissional gerado com sucesso!"
            );
            return doc;
        } catch (erro) {
            console.error("Erro ao gerar PDF:", erro);

            mostrarMensagem(
                erro.message ||
                "Não foi possível gerar o PDF. Consulta a consola."
            );
        }
    }
    // ==========================================
    // VALIDAÇÃO
    // ==========================================

    function validarNIFPortugal(nif) {
        nif = String(nif || "").replace(/\s/g, "");

        if (!/^\d{9}$/.test(nif)) return false;

        const numeros = nif.split("").map(Number);

        let soma = 0;

        for (let i = 0; i < 8; i++) {
            soma += numeros[i] * (9 - i);
        }

        const resto = soma % 11;

        const digitoControlo =
            resto < 2 ? 0 : 11 - resto;

        return digitoControlo === numeros[8];
    }

    function formularioValido() {
        if (!form.reportValidity()) return false;

        const nif = campo("nifEmpresa").value.trim();

        if (nif && !validarNIFPortugal(nif)) {
            mostrarMensagem(
                "O NIF da empresa não é válido. Verifica os 9 algarismos."
            );

            campo("nifEmpresa").focus();
            return false;
        }

        if (
            campo("data").value >
            campo("validade").value
        ) {
            mostrarMensagem(
                "A validade não pode ser anterior à data do orçamento."
            );

            return false;
        }

        return validarLinhas();
    }
    // ==========================================
    // EVENTOS
    // ==========================================
    async function guardarClienteNaNuvem(cliente) {
        exigirNuvem();

        const { data, error } = await supabaseDados
            .from("orcafacil_clientes")
            .insert({
                user_id: utilizadorNuvemId,
                nome: cliente.nome,
                nif: cliente.nif,
                telefone: cliente.telefone,
                email: cliente.email,
                morada: cliente.morada
            })
            .select("id,nome,nif,telefone,email,morada")
            .single();

        if (error) {
            throw new Error("Erro ao guardar o cliente: " + error.message);
        }

        const clientes = lerJSONLocal(CHAVE_CLIENTES, []);
        clientes.push(data);

        guardarJSONLocal(CHAVE_CLIENTES, clientes);

        mostrarClientes();
        atualizarSeletorClientes();

        return data;
    }

    async function atualizarClienteNaNuvem(id, cliente) {
        exigirNuvem();

        const { data, error } = await supabaseDados
            .from("orcafacil_clientes")
            .update({
                nome: cliente.nome,
                nif: cliente.nif,
                telefone: cliente.telefone,
                email: cliente.email,
                morada: cliente.morada
            })
            .eq("id", id)
            .eq("user_id", utilizadorNuvemId)
            .select("id,nome,nif,telefone,email,morada")
            .single();

        if (error) {
            throw new Error("Erro ao atualizar o cliente: " + error.message);
        }

        const clientes = lerJSONLocal(CHAVE_CLIENTES, []);
        const indice = clientes.findIndex(c => String(c.id) === String(id));

        if (indice >= 0) {
            clientes[indice] = data;
        }

        guardarJSONLocal(CHAVE_CLIENTES, clientes);

        mostrarClientes();
        atualizarSeletorClientes();

        return data;
    }

    async function eliminarClienteNaNuvem(id) {
        exigirNuvem();

        const { error } = await supabaseDados
            .from("orcafacil_clientes")
            .delete()
            .eq("id", id)
            .eq("user_id", utilizadorNuvemId);

        if (error) {
            throw new Error("Erro ao eliminar o cliente: " + error.message);
        }

        const clientes = lerJSONLocal(CHAVE_CLIENTES, [])
            .filter(c => String(c.id) !== String(id));

        guardarJSONLocal(CHAVE_CLIENTES, clientes);

        mostrarClientes();
        atualizarSeletorClientes();
    }
    function mostrarClientes() {
        const lista = campo("listaClientes");
        if (!lista) return;

        const clientes = lerJSONLocal(CHAVE_CLIENTES, []);

        lista.innerHTML = "";

        if (!clientes.length) {
            lista.textContent = "Ainda não existem clientes registados.";
            return;
        }

        clientes.forEach(cliente => {
            const elemento = document.createElement("div");
            elemento.className = "item-historico";

            const titulo = document.createElement("h3");
            titulo.textContent = cliente.nome;

            const nif = document.createElement("p");
            nif.textContent = "NIF: " + (cliente.nif || "-");

            const telefone = document.createElement("p");
            telefone.textContent = "Telefone: " + (cliente.telefone || "-");

            const email = document.createElement("p");
            email.textContent = "Email: " + (cliente.email || "-");

            const morada = document.createElement("p");
            morada.textContent = "Morada: " + (cliente.morada || "-");

            const botoes = document.createElement("div");
            botoes.className = "acoes";

            const editar = document.createElement("button");
            editar.type = "button";
            editar.className = "secundario";
            editar.textContent = "Editar";
            editar.dataset.acaoCliente = "editar";
            editar.dataset.id = cliente.id;

            const eliminar = document.createElement("button");
            eliminar.type = "button";
            eliminar.className = "remover";
            eliminar.textContent = "Eliminar";
            eliminar.dataset.acaoCliente = "eliminar";
            eliminar.dataset.id = cliente.id;

            botoes.append(editar, eliminar);

            elemento.append(
                titulo, nif, telefone, email, morada, botoes
            );

            lista.append(elemento);
        });
    }

    function atualizarSeletorClientes() {
        const seletor = campo("clienteSelecionado");
        if (!seletor) return;

        const valorAnterior = seletor.value;
        const clientes = lerJSONLocal(CHAVE_CLIENTES, []);

        seletor.innerHTML = "";

        const opcaoInicial = document.createElement("option");
        opcaoInicial.value = "";
        opcaoInicial.textContent = "Selecionar um cliente...";

        seletor.append(opcaoInicial);

        clientes.forEach(cliente => {
            const opcao = document.createElement("option");
            opcao.value = cliente.id;
            opcao.textContent = cliente.nome;
            seletor.append(opcao);
        });

        seletor.value = valorAnterior;
    }
    function instalarEventos() {
        if (eventosInstalados) return;

        eventosInstalados = true;

        campo("adicionar").addEventListener("click", () => {
            adicionarLinha();
            guardarRascunho();
        });

        linhas.addEventListener("input", () => {
            calcular();
            guardarRascunho();
        });

        linhas.addEventListener("change", () => {
            calcular();
            guardarRascunho();
        });

        linhas.addEventListener("click", event => {
            const botao = event.target.closest(".remover");

            if (botao) {
                botao.closest(".linha-trabalho").remove();
                calcular();
                guardarRascunho();
            }
        });

        // GESTÃO DE CLIENTES

        let clienteEmEdicao = null;

        const botaoNovoCliente = campo("mostrarFormularioCliente");
        const botaoGuardarCliente = campo("guardarCliente");
        const botaoCancelarCliente = campo("cancelarCliente");

        botaoNovoCliente.addEventListener("click", () => {
            clienteEmEdicao = null;

            campo("nomeCliente").value = "";
            campo("nifCliente").value = "";
            campo("telefoneCliente").value = "";
            campo("emailCliente").value = "";
            campo("moradaCliente").value = "";

            botaoGuardarCliente.textContent = "Guardar cliente";
            campo("mensagemCliente").textContent = "";
            campo("formularioCliente").hidden = false;

            campo("nomeCliente").focus();
        });

        botaoCancelarCliente.addEventListener("click", () => {
            clienteEmEdicao = null;
            campo("formularioCliente").hidden = true;
            campo("mensagemCliente").textContent = "";
        });

        botaoGuardarCliente.addEventListener("click", async () => {
            const cliente = {
                nome: campo("nomeCliente").value.trim(),
                nif: campo("nifCliente").value.trim(),
                telefone: campo("telefoneCliente").value.trim(),
                email: campo("emailCliente").value.trim(),
                morada: campo("moradaCliente").value.trim()
            };

            if (!cliente.nome) {
                campo("mensagemCliente").textContent =
                    "O nome do cliente é obrigatório.";
                return;
            }

            botaoGuardarCliente.disabled = true;
            campo("mensagemCliente").textContent = "A guardar...";

            try {
                if (clienteEmEdicao) {
                    await atualizarClienteNaNuvem(clienteEmEdicao, cliente);
                } else {
                    await guardarClienteNaNuvem(cliente);
                }

                clienteEmEdicao = null;
                campo("formularioCliente").hidden = true;
                campo("mensagemCliente").textContent =
                    "Cliente guardado com sucesso!";

                [
                    "nomeCliente",
                    "nifCliente",
                    "telefoneCliente",
                    "emailCliente",
                    "moradaCliente"
                ].forEach(id => campo(id).value = "");

            } catch (erro) {
                console.error(erro);
                campo("mensagemCliente").textContent = erro.message;

            } finally {
                botaoGuardarCliente.disabled = false;
            }
        });

        // EDITAR E ELIMINAR

        campo("listaClientes").addEventListener("click", async event => {
            const botao = event.target.closest("button[data-acao-cliente]");
            if (!botao) return;

            const id = botao.dataset.id;
            const acao = botao.dataset.acaoCliente;


            const clientes = lerJSONLocal(CHAVE_CLIENTES, []);
            const cliente = clientes.find(c => String(c.id) === String(id));

            if (!cliente) return;

            if (acao === "editar") {
                clienteEmEdicao = id;

                campo("nomeCliente").value = cliente.nome || "";
                campo("nifCliente").value = cliente.nif || "";
                campo("telefoneCliente").value = cliente.telefone || "";
                campo("emailCliente").value = cliente.email || "";
                campo("moradaCliente").value = cliente.morada || "";

                botaoGuardarCliente.textContent = "Atualizar cliente";
                campo("mensagemCliente").textContent = "";
                campo("formularioCliente").hidden = false;

                campo("nomeCliente").focus();
            }


            if (acao === "eliminar") {
                try {
                    // Consultar os orçamentos guardados deste utilizador.
                    const { data: orcamentos, error } = await supabaseDados
                        .from("orcafacil_orcamentos")
                        .select("dados")
                        .eq("user_id", utilizadorNuvemId);

                    if (error) {
                        throw new Error(
                            "Não foi possível verificar os orçamentos: " +
                            error.message
                        );
                    }

                    // Comparar o nome do cliente com o nome guardado nos orçamentos.
                    const nomeCliente = String(cliente.nome || "")
                        .trim()
                        .toLowerCase();

                    const quantidade = (orcamentos || []).filter(orcamento => {
                        const dados = orcamento.dados || {};

                        // Orçamentos novos: comparar pelo ID do cliente.
                        if (dados.clienteId) {
                            return String(dados.clienteId) === String(cliente.id);
                        }

                        // Orçamentos antigos: continuar a comparar pelo nome.
                        return String(dados.cliente || "")
                            .trim()
                            .toLowerCase() === nomeCliente;
                    }).length;

                    // Preparar a mensagem de confirmação.
                    let mensagemConfirmacao;

                    if (quantidade > 0) {
                        mensagemConfirmacao =
                            `Este cliente tem ${quantidade} orçamento(s) guardado(s).\n\n` +
                            "Se continuares, o cliente será eliminado da Gestão de Clientes, " +
                            "mas os orçamentos serão mantidos no histórico.\n\n" +
                            "Queres continuar?";
                    } else {
                        mensagemConfirmacao =
                            "Este cliente não tem orçamentos associados.\n\n" +
                            "Queres eliminá-lo?";
                    }

                    if (!confirm(mensagemConfirmacao)) return;

                    // Eliminar apenas o cliente. Os orçamentos não são alterados.
                    await eliminarClienteNaNuvem(id);

                    mostrarMensagem("Cliente eliminado com sucesso.");

                } catch (erro) {
                    console.error(erro);
                    mostrarMensagem(erro.message);
                }
            }

        });



        // SELECIONAR CLIENTE NO ORÇAMENTO

        campo("clienteSelecionado").addEventListener("change", () => {
            const id = campo("clienteSelecionado").value;

            const clientes = lerJSONLocal(CHAVE_CLIENTES, []);

            if (!id) {
                campo("cliente").value = "";
                campo("moradaObra").value = "";
                guardarRascunho();
                return;
            }

            const cliente = clientes.find(
                c => String(c.id) === String(id)
            );

            if (!cliente) return;

            campo("cliente").value = cliente.nome || "";
            campo("moradaObra").value = cliente.morada || "";

            guardarRascunho();
        });


        // AÇÕES DO HISTÓRICO

        campo("listaOrcamentos").addEventListener(
            "click",
            async event => {

                const botao = event.target.closest(
                    "button[data-acao]"
                );

                if (!botao) return;

                const id = botao.dataset.id;
                const acao = botao.dataset.acao;

                console.log("AÇÃO DO BOTÃO:", acao);

                const historico = obterHistorico();

                console.log("ENTREI NO EVENTO DE ABRIR HISTÓRICO");
                const orcamento = historico.find(
                    item => String(item.id) === String(id)
                );
                console.log("ID clicado:", id);
                console.log("Histórico:", historico);
                console.log("Orçamento encontrado:", orcamento);

                if (!orcamento) {
                    mostrarMensagem(
                        "Não foi possível encontrar esse orçamento."
                    );
                    return;
                }

                try {

                    if (acao === "criar-obra") {
                        const { data, error } = await supabaseDados.rpc(
                            "orcafacil_criar_obra",
                            {
                                p_orcamento_id: id
                            }
                        );

                        if (error) {
                            throw error;
                        }

                        if (!data || !data.id) {
                            throw new Error(
                                "Não foi possível confirmar a criação da obra."
                            );
                        }

                        mostrarMensagem(
                            "Obra criada ou já existente. ID: " + data.id
                        );

                        return;
                    }

                    if (acao === "responder") {

                        const resposta = prompt(
                            "Regista a resposta recebida do cliente:"
                        );

                        if (resposta === null) return;

                        if (!resposta.trim()) {
                            mostrarMensagem(
                                "Tens de escrever a resposta do cliente."
                            );
                            return;
                        }

                        const dadosAtualizados = {
                            ...orcamento,

                            seguimento: {
                                ...(orcamento.seguimento || {}),
                                estado: "Concluído",
                                dataResposta: new Date().toISOString(),
                                resposta: resposta.trim()
                            }
                        };

                        const { data, error } = await supabaseDados
                            .rpc("orcafacil_guardar_orcamento", {
                                p_id: id,
                                p_dados: dadosAtualizados
                            })
                            .single();

                        if (error) throw error;

                        const guardado = {
                            ...(data.dados || dadosAtualizados),
                            id: data.id,
                            numero: data.numero
                        };

                        const historicoAtualizado = obterHistorico().map(item =>
                            String(item.id) === String(id)
                                ? guardado
                                : item
                        );

                        guardarHistoricoLocal(historicoAtualizado);

                        mostrarMensagem(
                            "Resposta do cliente registada com sucesso."
                        );

                        await mostrarHistorico();

                        return;
                    }
                    if (acao === "revogar") {

                        const confirmar = window.confirm(
                            "Tens a certeza de que pretendes revogar este link?"
                        );

                        if (!confirmar) return;

                        const { data, error } = await supabaseDados.rpc(
                            "orcafacil_revogar_link_aprovacao",
                            {
                                p_orcamento_id: id
                            }
                        );

                        if (error) throw error;

                        if (!data) {
                            alert("Não foi possível revogar o link.");
                            return;
                        }

                        alert("Link de aprovação revogado com sucesso.");

                        await mostrarHistorico();

                        return;
                    }
                    if (acao === "aprovar") {
                        console.log("ENTREI NA CRIAÇÃO DO LINK");

                        const { data: token, error } = await supabaseDados.rpc(
                            "orcafacil_gerar_link_aprovacao",
                            {
                                p_orcamento_id: id
                            }
                        );
                        console.log("RESPOSTA DO SUPABASE:", { token, error });
                        if (error) throw error;

                        if (!token) {
                            throw new Error("Não foi possível gerar o link de aprovação.");
                        }

                        const url = new URL(window.location.href);

                        url.protocol = "https:";

                        url.search = "";
                        url.hash = "";

                        url.searchParams.set("aprovacao", token);

                        const link = url.toString();

                        console.log("LINK GERADO:", link);

                        linkAprovacaoAtual = link;
                        orcamentoAprovacaoAtual = orcamento;

                        campo("janelaAprovacao").hidden = false;

                        await mostrarHistorico();
                        return;
                    }

                    if (acao === "abrir") {
                        // Carregar o orçamento selecionado
                        preencherFormulario(orcamento);

                        // Abrir a secção dos orçamentos
                        abrirPagina("orcamentos");

                        // Fechar o histórico
                        campo("historicoOrcamentos").hidden = true;

                        // Guardar o orçamento carregado como rascunho
                        guardarRascunho();

                        // Informar o utilizador
                        mostrarMensagem("Orçamento carregado para edição.");

                        // Abrir visualmente o formulário
                        form.scrollIntoView({
                            behavior: "smooth",
                            block: "start"
                        });
                    }


                    if (acao === "duplicar") {

                        const copia = {
                            ...orcamento,
                            numero: "",
                            data: new Date(
                                Date.now() - new Date().getTimezoneOffset() * 60000
                            ).toISOString().slice(0, 10),
                            id: null,
                            seguimento: null,
                            atualizadoEm: new Date().toISOString()
                        };

                        preencherFormulario(copia);

                        orcamentoAtualId = null;

                        abrirPagina("orcamentos");

                        guardarRascunho();

                        campo("historicoOrcamentos").hidden = true;

                        mostrarMensagem(
                            "Orçamento duplicado. O número será atribuído quando for guardado."
                        );

                        form.scrollIntoView({
                            behavior: "smooth",
                            block: "start"
                        });
                    }

                    if (acao === "eliminar") {
                        if (!confirm(
                            "Tens a certeza de que queres eliminar este orçamento?"
                        )) {
                            return;
                        }

                        await eliminarOrcamentoDaNuvem(orcamento);

                        guardarHistoricoLocal(
                            historico.filter(
                                item => item.numero !== orcamento.numero
                            )
                        );

                        if (orcamentoAtualId === id) {
                            orcamentoAtualId = null;
                        }

                        mostrarHistorico();

                        mostrarMensagem(
                            "Orçamento eliminado da nuvem."
                        );
                    }

                } catch (erro) {
                    console.error(erro);
                    mostrarMensagem(erro.message);
                }
            }
        );
        // ABRIR HISTÓRICO

        campo("abrirHistorico").addEventListener("click", () => {
            mostrarHistorico();

            campo("historicoOrcamentos").scrollIntoView({
                behavior: "smooth"
            });
        });

        campo("abrirClientes").addEventListener("click", () => {
            abrirPagina("clientes");

            campo("gestaoClientes").scrollIntoView({
                behavior: "smooth"
            });
        });

        // NOVO ORÇAMENTO

        campo("novoOrcamento").addEventListener(
            "click",
            async () => {

                if (!confirm(
                    "Queres guardar o orçamento atual e começar um novo?"
                )) {
                    return;
                }

                try {
                    const temConteudo =
                        campo("cliente").value.trim() ||
                        obterLinhas().some(
                            item => item.descricao.trim()
                        );

                    if (
                        temConteudo &&
                        !await guardarNoHistorico()
                    ) {
                        return;
                    }

                    const empresa = dadosProfissional();

                    aRestaurarDados = true;

                    form.reset();
                    linhas.innerHTML = "";

                    campo("empresa").value =
                        empresa.empresa || "";

                    campo("nifEmpresa").value =
                        empresa.nifEmpresa || "";

                    campo("contacto").value =
                        empresa.contacto || "";

                    campo("moradaEmpresa").value =
                        empresa.moradaEmpresa || "";

                    iniciarDatas();

                    adicionarLinha();

                    campo("numero").value = "";

                    orcamentoAtualId = null;

                    aRestaurarDados = false;

                    guardarDadosProfissional();
                    calcular();
                    guardarRascunho();

                    campo("historicoOrcamentos").hidden = true;

                    abrirPagina("orcamentos");

                    mostrarMensagem(
                        "Novo orçamento criado. O número será atribuído quando for guardado."
                    );

                    window.scrollTo({
                        top: 0,
                        behavior: "smooth"
                    });

                } catch (erro) {
                    aRestaurarDados = false;
                    console.error(erro);
                    mostrarMensagem(erro.message);
                }
            }
        );
        // DADOS PROFISSIONAIS

        [
            "empresa",
            "nifEmpresa",
            "contacto",
            "moradaEmpresa"
        ].forEach(id => {
            campo(id).addEventListener(
                "input",
                guardarDadosProfissional
            );

            campo(id).addEventListener(
                "change",
                guardarDadosProfissional
            );
        });

        // LOGÓTIPO

        campo("logotipo").addEventListener(
            "change",
            async () => {
                try {
                    await obterLogotipo();

                    mostrarMensagem(
                        "Logótipo guardado na tua conta."
                    );

                } catch (erro) {
                    mostrarMensagem(erro.message);
                    campo("logotipo").value = "";
                }
            }
        );

        // CAMPOS DO RASCUNHO

        [
            "cliente",
            "moradaObra",
            "numero",
            "data",
            "validade",
            "notas"
        ].forEach(id => {
            campo(id).addEventListener(
                "input",
                guardarRascunho
            );

            campo(id).addEventListener(
                "change",
                guardarRascunho
            );
        });

        // GERAR PDF

        form.addEventListener("submit", async event => {
            event.preventDefault();
            event.stopPropagation();

            mostrarMensagem("");

            if (!formularioValido()) return;

            try {
                await sincronizarGravacoesPendentes();

                if (!await guardarNoHistorico()) return;

                await guardarRascunhoNaNuvem();

                await gerarPDF();

                mostrarHistorico();

            } catch (erro) {
                console.error(erro);
                mostrarMensagem(erro.message);
            }
        });

        // IMPRIMIR

        campo("imprimir").addEventListener(
            "click",
            async () => {

                mostrarMensagem("");

                if (!formularioValido()) return;

                try {
                    await sincronizarGravacoesPendentes();

                    if (!await guardarNoHistorico()) return;

                    await guardarRascunhoNaNuvem();

                    mostrarMensagem(
                        "Orçamento guardado com sucesso!"
                    );

                    mostrarHistorico();

                } catch (erro) {
                    console.error(erro);
                    mostrarMensagem(erro.message);
                }
            }
        );


        // JANELA E ENVIO DE ORÇAMENTO POR EMAIL

        const janelaEmail = campo("janelaEmail");
        const emailDestino = campo("emailDestino");
        const botaoCancelarEmail = campo("cancelarEmail");
        const botaoConfirmarEmail = campo("confirmarEmail");

        // Abrir janela de envio
        campo("enviarEmail").addEventListener("click", () => {

            mostrarMensagem("");

            if (!formularioValido()) return;

            const clienteId = campo("clienteSelecionado").value;
            const clientes = lerJSONLocal(CHAVE_CLIENTES, []);

            const cliente = clientes.find(
                c => String(c.id) === String(clienteId)
            );

            emailDestino.value = cliente?.email || "";

            janelaEmail.hidden = false;
            emailDestino.focus();
        });

        // Cancelar envio
        botaoCancelarEmail.addEventListener("click", () => {
            janelaEmail.hidden = true;
            mostrarMensagem("");
        });

        // Confirmar e enviar

        botaoConfirmarEmail.addEventListener("click", async () => {

            const email = emailDestino.value.trim();

            if (!emailDestino.checkValidity()) {
                emailDestino.reportValidity();
                return;
            }

            botaoConfirmarEmail.disabled = true;
            botaoCancelarEmail.disabled = true;

            mostrarMensagem("A preparar o envio...");

            try {
                await sincronizarGravacoesPendentes();

                if (!await guardarNoHistorico()) return;

                await guardarRascunhoNaNuvem();

                const doc = await gerarPDF(false);

                if (!doc) {
                    throw new Error("Não foi possível gerar o PDF.");
                }

                const numero = campo("numero").value.trim();

                const nomeSeguro = numero.replace(
                    /[^a-zA-Z0-9_-]/g,
                    "_"
                );

                const { data, error } =
                    await supabaseDados.functions.invoke(
                        "enviar-orcamento-email",
                        {
                            body: {
                                to: email,
                                cliente: campo("cliente").value.trim(),
                                numero: numero,
                                pdfBase64: doc.output("datauristring"),
                                fileName: `Orcamento_${nomeSeguro || "novo"}.pdf`
                            }
                        }
                    );

                if (error) throw error;

                if (!data || !data.sucesso) {
                    throw new Error(
                        data?.erro || "Não foi possível enviar o email."
                    );
                }

                // ==========================================
                // REGISTAR ENVIO E CALCULAR 3 DIAS ÚTEIS
                // ==========================================

                const dataEnvio = new Date();
                const dataSeguimento = new Date(dataEnvio);

                let diasUteis = 0;

                while (diasUteis < 3) {
                    dataSeguimento.setDate(
                        dataSeguimento.getDate() + 1
                    );

                    const diaSemana = dataSeguimento.getDay();

                    if (diaSemana !== 0 && diaSemana !== 6) {
                        diasUteis++;
                    }
                }

                const dataSeguimentoFormatada =
                    dataSeguimento.getFullYear() + "-" +
                    String(dataSeguimento.getMonth() + 1).padStart(2, "0") + "-" +
                    String(dataSeguimento.getDate()).padStart(2, "0");

                campo("estadoOrcamento").value = "Enviado ao cliente";

                seguimentoAtual = {
                    dataEnvio: dataEnvio.toISOString(),
                    prazoDiasUteis: 3,
                    dataSeguimento: dataSeguimentoFormatada,
                    estado: "Pendente",
                    dataResposta: null,
                    resposta: "",
                    emailDestino: email
                };

                // Guardar novamente o orçamento com o seguimento.
                // Limpar a variável temporária mesmo que a gravação falhe.

                let seguimentoGuardado = false;

                try {
                    seguimentoGuardado = await guardarNoHistorico();
                } finally {
                    seguimentoAtual = null;
                }

                janelaEmail.hidden = true;

                if (seguimentoGuardado) {
                    mostrarMensagem(
                        "Orçamento enviado com sucesso! " +
                        "Seguimento agendado para " +
                        dataSeguimentoFormatada + "."
                    );
                } else {
                    mostrarMensagem(
                        "O email foi enviado, mas não foi possível " +
                        "guardar o registo de seguimento. " +
                        "Verifica a gravação do orçamento."
                    );
                }

                mostrarHistorico();

            } catch (erro) {
                console.error("Erro ao enviar email:", erro);

                mostrarMensagem(
                    erro.message || "Ocorreu um erro ao enviar o email."
                );

            } finally {
                botaoConfirmarEmail.disabled = false;
                botaoCancelarEmail.disabled = false;
            }
        });

        // ==========================================
        // JANELA DE ENVIO DO LINK DE APROVAÇÃO
        // ==========================================

        // FECHAR JANELA

        campo("fecharJanelaAprovacao").addEventListener(
            "click",
            () => {
                campo("janelaAprovacao").hidden = true;
            }
        );

        // COPIAR LINK

        campo("copiarLinkAprovacao").addEventListener(
            "click",
            async () => {

                if (!linkAprovacaoAtual) {
                    mostrarMensagem("Não existe nenhum link para copiar.");
                    return;
                }

                try {
                    await navigator.clipboard.writeText(
                        linkAprovacaoAtual
                    );

                    mostrarMensagem(
                        "Link de aprovação copiado com sucesso!"
                    );

                } catch (erro) {
                    console.error("Erro ao copiar link:", erro);

                    window.prompt(
                        "Copia o link de aprovação:",
                        linkAprovacaoAtual
                    );
                }
            }
        );

        // ENVIAR POR WHATSAPP
        // ENVIAR LINK DE APROVAÇÃO POR EMAIL
        campo("emailLinkAprovacao").addEventListener(
            "click",
            async () => {

                if (!linkAprovacaoAtual || !orcamentoAprovacaoAtual) {
                    mostrarMensagem("Não existe nenhum link de aprovação.");
                    return;
                }

                const email = window.prompt(
                    "Introduz o endereço de email do cliente:"
                );

                if (email === null || !email.trim()) {
                    return;
                }

                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
                    mostrarMensagem("O endereço de email não é válido.");
                    return;
                }

                const botao = campo("emailLinkAprovacao");

                botao.disabled = true;

                try {

                    const { data, error } =
                        await supabaseDados.functions.invoke(
                            "enviar-orcamento-email",
                            {
                                body: {
                                    to: email.trim(),
                                    cliente: orcamentoAprovacaoAtual.cliente,
                                    numero: orcamentoAprovacaoAtual.numero,
                                    linkAprovacao: linkAprovacaoAtual
                                }
                            }
                        );

                    if (error) {
                        throw error;
                    }

                    if (!data?.sucesso) {
                        throw new Error(
                            data?.erro || "Não foi possível enviar o email."
                        );
                    }

                    mostrarMensagem(
                        "Link de aprovação enviado por email com sucesso!"
                    );

                    campo("janelaAprovacao").hidden = true;

                } catch (erro) {

                    console.error("Erro ao enviar link:", erro);

                    mostrarMensagem(
                        "Não foi possível enviar o email. Verifica a ligação e tenta novamente."
                    );

                } finally {
                    botao.disabled = false;
                }
            }
        );
        campo("whatsappLinkAprovacao").addEventListener(
            "click",
            () => {

                if (!linkAprovacaoAtual) {
                    mostrarMensagem("Não existe nenhum link para enviar.");
                    return;
                }

                const clientes = lerJSONLocal(CHAVE_CLIENTES, []);

                const idCliente = orcamentoAprovacaoAtual?.clienteId;

                let cliente = clientes.find(
                    c => String(c.id) === String(idCliente)
                );

                // Se não encontrar pelo ID, procura pelo nome.
                if (!cliente) {
                    cliente = clientes.find(
                        c =>
                            (c.nome || "").trim().toLowerCase() ===
                            (orcamentoAprovacaoAtual?.cliente || "")
                                .trim().toLowerCase()
                    );
                }

                let telefone = (cliente?.telefone || "").trim();

                // Se não existir telefone, pedir ao profissional.
                if (!telefone) {
                    telefone = window.prompt(
                        "Este cliente não tem telefone registado. Introduz o número de WhatsApp, incluindo o indicativo do país se não for português:"
                    );

                    if (telefone === null || !telefone.trim()) {
                        return;
                    }
                }

                // Preparar o número para o WhatsApp.
                let numeroWhatsApp = telefone.replace(/\D/g, "");

                if (numeroWhatsApp.startsWith("00")) {
                    numeroWhatsApp = numeroWhatsApp.slice(2);
                }

                // Assumir indicativo português para números com 9 dígitos.
                if (numeroWhatsApp.length === 9) {
                    numeroWhatsApp = "351" + numeroWhatsApp;
                }

                if (
                    numeroWhatsApp.length < 10 ||
                    numeroWhatsApp.length > 15
                ) {
                    alert("O número de telemóvel não parece válido.");
                    return;
                }

                const nomeCliente =
                    orcamentoAprovacaoAtual?.cliente || "Cliente";

                const numeroOrcamento =
                    orcamentoAprovacaoAtual?.numero || "";

                const mensagem =
                    `Olá ${nomeCliente}, segue o link para consultar e aprovar o orçamento ${numeroOrcamento}: ${linkAprovacaoAtual}`;

                const urlWhatsApp =
                    "https://wa.me/" +
                    numeroWhatsApp +
                    "?text=" +
                    encodeURIComponent(mensagem);

                window.open(urlWhatsApp, "_blank");
            }
        );


        // CÓPIAS DE SEGURANÇA

        const botaoExportar = campo("exportarBackup");

        if (botaoExportar) {
            botaoExportar.addEventListener(
                "click",
                exportarBackup
            );
        }

        const botaoImportar = campo("importarBackup");
        const ficheiroBackup = campo("ficheiroBackup");

        if (botaoImportar && ficheiroBackup) {
            botaoImportar.addEventListener(
                "click",
                () => ficheiroBackup.click()
            );

            ficheiroBackup.addEventListener(
                "change",
                () => importarBackup(ficheiroBackup.files[0])
            );
        }
    }
    // ==========================================
    // INICIALIZAÇÃO DA APLICAÇÃO
    // ==========================================

    async function iniciarAplicacaoOrcaFacil() {

        if (!form || !linhas || !mensagem) {
            throw new Error(
                "Não foram encontrados todos os elementos do formulário."
            );
        }

        // Carregar sempre os dados da conta atual.
        dadosNuvemCarregados = false;

        await carregarDadosDaNuvem();

        instalarEventos();

        mostrarClientes();
        atualizarSeletorClientes();

        aRestaurarDados = true;

        iniciarDatas();

        const profissional = lerJSONLocal(
            CHAVE_PROFISSIONAL,
            {}
        );

        campo("empresa").value =
            profissional.empresa || "";

        campo("nifEmpresa").value =
            profissional.nifEmpresa || "";

        campo("contacto").value =
            profissional.contacto || "";

        campo("moradaEmpresa").value =
            profissional.moradaEmpresa || "";

        const rascunho = lerJSONLocal(
            CHAVE_RASCUNHO,
            null
        );

        if (rascunho && rascunho.numero) {
            preencherFormulario(rascunho);

        } else {
            campo("cliente").value = "";
            campo("moradaObra").value = "";
            campo("notas").value = "";

            linhas.innerHTML = "";

            adicionarLinha(
                "Trabalhos de pintura",
                1,
                100,
                23
            );

            campo("numero").value = "";

            orcamentoAtualId = null;
        }

        calcular();

        aRestaurarDados = false;

        // Guardar apenas quando o utilizador tem acesso.
        const { data: temAcesso, error: erroAcesso } =
            await window.orcafacilSupabase.rpc("orcafacil_tem_acesso");

        if (erroAcesso) {
            throw erroAcesso;
        }

        if (temAcesso) {
            await guardarDadosProfissionalNaNuvem();
            await guardarRascunhoNaNuvem();
        }
        console.log(
            "OrçaFácil pronto: dados sincronizados com o Supabase."
        );

        mostrarHistorico();

        campo("historicoOrcamentos").hidden = true;
    }
    // ==========================================
    // DISPONIBILIZAR FUNÇÕES AO AUTH.JS
    // ==========================================

    // Inicializar a aplicação
    window.iniciarAplicacaoOrcaFacil =
        iniciarAplicacaoOrcaFacil;

    console.log(
        "Teste: função de inicialização disponível:",
        typeof window.iniciarAplicacaoOrcaFacil
    );

    // Sincronizar os dados antes de terminar sessão
    window.prepararTerminarSessao = async function () {

        exigirNuvem();

        await sincronizarGravacoesPendentes();

        console.log(
            "Dados sincronizados. Pronto para terminar sessão."
        );
    };


    // ==========================================
    // NAVEGAÇÃO DA BARRA LATERAL
    // ==========================================


    async function abrirPagina(seccao) {
        const area = document.getElementById("areaTrabalho");
        const conta = document.getElementById("minhaConta");

        if (!area || !conta) return;

        const intro = area.querySelector(".intro");
        const paineis = area.querySelectorAll(":scope > .painel");
        const historico = document.getElementById("historicoOrcamentos");
        const clientes = document.getElementById("gestaoClientes");
        const formulario = document.getElementById("formOrcamento");
        const obras = document.getElementById("gestaoObras");
        const planeamento = document.getElementById("planeamentoObras");
        const intelligence = document.getElementById("painelIntelligence");
        const aviso = area.querySelector(".aviso");

        // Esconder todas as áreas
        area.hidden = false;
        conta.hidden = true;

        if (intro) intro.hidden = true;
        paineis.forEach(painel => painel.hidden = true);
        if (historico) historico.hidden = true;
        if (clientes) clientes.hidden = true;
        if (formulario) formulario.hidden = true;
        if (obras) obras.hidden = true;
        if (aviso) aviso.hidden = true;

        // Mostrar apenas a área selecionada
        switch (seccao) {
            case "painel":
                if (intro) intro.hidden = false;
                if (paineis.length > 0) paineis[0].hidden = false;
                break;

            case "orcamentos":
                if (formulario) formulario.hidden = false;
                if (aviso) aviso.hidden = false;
                break;

            case "clientes":
                if (clientes) clientes.hidden = false;
                if (typeof mostrarClientes === "function") {
                    mostrarClientes();
                }
                break;

            case "historico":
                if (historico) historico.hidden = false;
                if (typeof mostrarHistorico === "function") {
                    mostrarHistorico();
                }
                break;

            case "obras":
                if (obras) obras.hidden = false;
                if (typeof mostrarObras === "function") {
                    mostrarObras();
                }
                break;


            case "planeamento":
                if (planeamento) planeamento.hidden = false;

                if (typeof mostrarListaPlaneamentoObras === "function") {
                    await mostrarListaPlaneamentoObras();
                }
                break;

            case "intelligence":
                if (intelligence) intelligence.hidden = false;
                break;


            case "conta":
                area.hidden = true;
                conta.hidden = false;
                break;
        }
    }


    document.querySelectorAll(".nav-item").forEach(item => {
        item.addEventListener("click", function (event) {
            event.preventDefault();

            document.querySelectorAll(".nav-item").forEach(link => {
                link.classList.remove("ativo");
            });

            this.classList.add("ativo");

            if (this.dataset.seccao === "novo") {
                campo("novoOrcamento").click();
                return;
            }

            abrirPagina(this.dataset.seccao);
        });
    });
    // Abrir o painel inicial por defeito
    abrirPagina("painel");

    // ==========================================
    // BIBLIOTECA DE TRABALHOS
    // ==========================================

    let trabalhosBiblioteca = [];
    let idTrabalhoEmEdicao = null;


    const modalBiblioteca = document.getElementById("modalBiblioteca");
    const botaoFecharBiblioteca = document.getElementById("fecharBiblioteca");
    const listaBiblioteca = document.getElementById("listaBiblioteca");
    const pesquisaBiblioteca = document.getElementById("pesquisaBiblioteca");

    const botaoGuardarBiblioteca = document.getElementById("guardarBiblioteca");


    // Apresentar os trabalhos na biblioteca
    function apresentarBiblioteca() {

        if (!listaBiblioteca) return;

        const pesquisa = pesquisaBiblioteca
            ? pesquisaBiblioteca.value.trim().toLowerCase()
            : "";

        const filtrados = trabalhosBiblioteca.filter(trabalho =>
            trabalho.descricao.toLowerCase().includes(pesquisa)
        );

        listaBiblioteca.textContent = "";

        if (filtrados.length === 0) {
            listaBiblioteca.textContent = "Não foram encontrados trabalhos.";
            return;
        }

        filtrados.forEach(trabalho => {

            const elemento = document.createElement("div");
            elemento.className = "item-biblioteca";

            const informacao = document.createElement("div");

            const descricao = document.createElement("strong");
            descricao.textContent = trabalho.descricao;

            const detalhes = document.createElement("p");
            detalhes.textContent =
                `Custo: ${Number(trabalho.custo_unitario || 0).toFixed(2)} € / ${trabalho.unidade} | ` +
                `Venda: ${Number(trabalho.preco_unitario || 0).toFixed(2)} € / ${trabalho.unidade} | ` +
                `IVA: ${trabalho.taxa_iva}%`;

            informacao.appendChild(descricao);
            informacao.appendChild(detalhes);

            const botoes = document.createElement("div");

            const botaoAdicionar = document.createElement("button");
            botaoAdicionar.type = "button";
            botaoAdicionar.textContent = "Adicionar";
            botaoAdicionar.dataset.acao = "adicionar";
            botaoAdicionar.dataset.id = trabalho.id;

            const botaoEditar = document.createElement("button");
            botaoEditar.type = "button";
            botaoEditar.textContent = "Editar";
            botaoEditar.dataset.acao = "editar";
            botaoEditar.dataset.id = trabalho.id;

            const botaoEliminar = document.createElement("button");
            botaoEliminar.type = "button";
            botaoEliminar.textContent = "Eliminar";
            botaoEliminar.dataset.acao = "eliminar";
            botaoEliminar.dataset.id = trabalho.id;

            botoes.appendChild(botaoAdicionar);
            botoes.appendChild(botaoEditar);
            botoes.appendChild(botaoEliminar);

            elemento.appendChild(informacao);
            elemento.appendChild(botoes);

            listaBiblioteca.appendChild(elemento);
        });
    }


    // Atualizar a biblioteca a partir do Supabase
    async function atualizarBiblioteca() {

        listaBiblioteca.textContent = "A carregar biblioteca...";

        try {
            trabalhosBiblioteca = await carregarBiblioteca();
            apresentarBiblioteca();
        } catch (erro) {
            console.error("Erro na biblioteca:", erro);
            listaBiblioteca.textContent = "Não foi possível carregar a biblioteca.";
        }
    }


    // Abrir biblioteca
    const botaoAbrirBiblioteca =
        document.getElementById("abrirBiblioteca");

    if (botaoAbrirBiblioteca && modalBiblioteca) {

        botaoAbrirBiblioteca.addEventListener("click", async () => {

            modalBiblioteca.hidden = false;

            if (pesquisaBiblioteca) {
                pesquisaBiblioteca.value = "";
            }

            await atualizarBiblioteca();
        });
    }


    // Fechar biblioteca
    if (botaoFecharBiblioteca && modalBiblioteca) {

        botaoFecharBiblioteca.addEventListener("click", () => {
            modalBiblioteca.hidden = true;
        });
    }


    if (modalBiblioteca) {

        modalBiblioteca.addEventListener("click", evento => {

            if (evento.target === modalBiblioteca) {
                modalBiblioteca.hidden = true;
            }
        });
    }


    // Pesquisa de trabalhos
    if (pesquisaBiblioteca) {

        pesquisaBiblioteca.addEventListener("input", () => {
            apresentarBiblioteca();
        });
    }


    // Ações dos trabalhos
    if (listaBiblioteca) {

        listaBiblioteca.addEventListener("click", async evento => {

            const botao = evento.target.closest("button[data-acao]");

            if (!botao) return;

            const id = botao.dataset.id;
            const acao = botao.dataset.acao;

            const trabalho = trabalhosBiblioteca.find(item =>
                String(item.id) === String(id)
            );

            if (!trabalho) return;


            // ADICIONAR AO ORÇAMENTO
            if (acao === "adicionar") {

                adicionarLinha(
                    trabalho.descricao,
                    1,
                    Number(trabalho.preco_unitario),
                    Number(trabalho.taxa_iva),
                    trabalho.unidade,
                    Number(trabalho.custo_unitario || 0)
                );

                // Garantir que a secção dos orçamentos está visível.
                abrirPagina("orcamentos");

                // Fechar a biblioteca.
                modalBiblioteca.hidden = true;

                // Guardar o rascunho com o novo trabalho.
                guardarRascunho();

                // Mostrar a nova linha no ecrã.
                const ultimaLinha = linhas.lastElementChild;

                if (ultimaLinha) {
                    ultimaLinha.scrollIntoView({
                        behavior: "smooth",
                        block: "center"
                    });
                }

                mostrarMensagem(
                    "Trabalho adicionado ao orçamento com sucesso."
                );

                return;
            }

            // EDITAR TRABALHO
            if (acao === "editar") {

                idTrabalhoEmEdicao = trabalho.id;

                document.getElementById("bibliotecaDescricao").value =
                    trabalho.descricao;

                document.getElementById("bibliotecaUnidade").value =
                    trabalho.unidade;
                document.getElementById("bibliotecaCusto").value =
                    trabalho.custo_unitario || 0;

                document.getElementById("bibliotecaPreco").value =
                    trabalho.preco_unitario;

                document.getElementById("bibliotecaIVA").value =
                    trabalho.taxa_iva;

                botaoGuardarBiblioteca.textContent = "Atualizar trabalho";

                let botaoCancelar = document.getElementById("cancelarEdicaoBiblioteca");

                if (!botaoCancelar) {

                    botaoCancelar = document.createElement("button");
                    botaoCancelar.type = "button";
                    botaoCancelar.id = "cancelarEdicaoBiblioteca";
                    botaoCancelar.textContent = "Cancelar edição";

                    botaoGuardarBiblioteca.insertAdjacentElement(
                        "afterend",
                        botaoCancelar
                    );

                    botaoCancelar.addEventListener("click", cancelarEdicaoBiblioteca);
                }
            }


            // ELIMINAR TRABALHO
            if (acao === "eliminar") {

                const confirmar = confirm(
                    `Queres eliminar o trabalho "${trabalho.descricao}" da biblioteca?`
                );

                if (!confirmar) return;

                try {

                    const { error } = await supabaseDados
                        .from("orcafacil_biblioteca")
                        .delete()
                        .eq("id", trabalho.id)
                        .eq("user_id", utilizadorNuvemId);

                    if (error) throw error;

                    await atualizarBiblioteca();

                } catch (erro) {

                    console.error("Erro ao eliminar trabalho:", erro);

                    alert("Não foi possível eliminar o trabalho: " + erro.message);
                }
            }
        });
    }


    // Cancelar edição
    function cancelarEdicaoBiblioteca() {

        idTrabalhoEmEdicao = null;

        document.getElementById("bibliotecaDescricao").value = "";
        document.getElementById("bibliotecaUnidade").value = "un.";
        document.getElementById("bibliotecaCusto").value = "0";
        document.getElementById("bibliotecaPreco").value = "";
        document.getElementById("bibliotecaIVA").value = "23";

        botaoGuardarBiblioteca.textContent = "Guardar trabalho";

        const botaoCancelar = document.getElementById("cancelarEdicaoBiblioteca");

        if (botaoCancelar) {
            botaoCancelar.remove();
        }
    }


    // Guardar ou atualizar trabalho
    if (botaoGuardarBiblioteca) {

        botaoGuardarBiblioteca.addEventListener("click", async () => {

            const descricao = document.getElementById("bibliotecaDescricao").value.trim();
            const unidade = document.getElementById("bibliotecaUnidade").value.trim();
            const preco = Number(document.getElementById("bibliotecaPreco").value);
            const taxa = Number(document.getElementById("bibliotecaIVA").value);

            if (
                !descricao ||
                !unidade ||
                document.getElementById("bibliotecaPreco").value === "" ||
                !Number.isFinite(preco) ||
                preco < 0
            ) {
                alert("Preenche corretamente a descrição, unidade e preço.");
                return;
            }

            try {

                if (!utilizadorNuvemId) {
                    throw new Error("Não foi possível identificar o utilizador.");
                }

                const custo = Number(
                    document.getElementById("bibliotecaCusto").value || 0
                );

                const dadosTrabalho = {
                    descricao: descricao,
                    unidade: unidade,
                    custo_unitario: custo,
                    preco_unitario: preco,
                    taxa_iva: taxa
                };

                let resultado;

                if (idTrabalhoEmEdicao !== null) {

                    resultado = await supabaseDados
                        .from("orcafacil_biblioteca")
                        .update(dadosTrabalho)
                        .eq("id", idTrabalhoEmEdicao)
                        .eq("user_id", utilizadorNuvemId);

                } else {

                    resultado = await supabaseDados
                        .from("orcafacil_biblioteca")
                        .insert({
                            ...dadosTrabalho,
                            user_id: utilizadorNuvemId
                        });
                }

                if (resultado.error) throw resultado.error;

                const estavaEmEdicao = idTrabalhoEmEdicao !== null;

                cancelarEdicaoBiblioteca();

                await atualizarBiblioteca();

                alert(
                    estavaEmEdicao
                        ? "Trabalho atualizado com sucesso!"
                        : "Trabalho guardado com sucesso!"
                );
            } catch (erro) {

                console.error("Erro ao guardar trabalho:", erro);

                alert("Não foi possível guardar o trabalho: " + erro.message);
            }
        });
    }


    // ==========================================
    // ORÇAFÁCIL INTELLIGENCE
    // ==========================================

    const intelligencePergunta = document.getElementById("intelligencePergunta");
    const intelligenceEnviar = document.getElementById("intelligenceEnviar");
    const intelligenceMensagens = document.getElementById("intelligenceMensagens");

    async function consultarIntelligence(pergunta) {
        if (!pergunta || !pergunta.trim()) return;

        if (!window.orcafacilSupabase) {
            alert("A ligação ao Supabase não está disponível.");
            return;
        }

        if (!intelligenceMensagens) {
            alert("Não foi encontrada a área de mensagens do Intelligence.");
            return;
        }

        const textoPergunta = pergunta.trim();

        const mensagemUtilizador = document.createElement("div");
        mensagemUtilizador.className = "intelligence-mensagem intelligence-utilizador";
        mensagemUtilizador.textContent = textoPergunta;
        intelligenceMensagens.appendChild(mensagemUtilizador);

        const mensagemResposta = document.createElement("div");
        mensagemResposta.className = "intelligence-mensagem intelligence-assistente";
        mensagemResposta.textContent = "A analisar os dados da empresa...";
        intelligenceMensagens.appendChild(mensagemResposta);

        intelligenceMensagens.scrollTop = intelligenceMensagens.scrollHeight;

        if (intelligenceEnviar) {
            intelligenceEnviar.disabled = true;
        }

        try {
            const { data, error } = await window.orcafacilSupabase.functions.invoke(
                "orcafacil-intelligence",
                { body: {} }
            );

            if (error) throw error;
            if (!data || !data.sucesso) {
                throw new Error(data?.erro || "Não foi possível obter os dados.");
            }

            const indicadores = data.indicadores;
            const perguntaNormalizada = textoPergunta.toLowerCase();

            let resposta = "";

            if (
                perguntaNormalizada.includes("risco") ||
                perguntaNormalizada.includes("prejuízo") ||
                perguntaNormalizada.includes("prejuizo")
            ) {
                const obrasRisco =
                    data.alertas?.obras_com_custo_superior_ao_valor_orcamentado || [];

                if (obrasRisco.length === 0) {
                    resposta = "Não existem obras com custos reais superiores ao valor orçamentado.\n\n";
                    resposta += "Foram analisadas " + indicadores.total_obras + " obras.";
                } else {
                    resposta = "Foram identificadas " + obrasRisco.length + " obras em risco:\n\n";

                    obrasRisco.forEach((obra) => {
                        resposta += obra.numero + ": diferença de " +
                            obra.diferenca.toFixed(2) + " €.\n";
                    });
                }
            } else if (
                perguntaNormalizada.includes("pagamento") ||
                perguntaNormalizada.includes("receber") ||
                perguntaNormalizada.includes("atraso")
            ) {
                resposta =
                    "RESUMO DOS PAGAMENTOS\n\n" +
                    "Pagamentos registados: " +
                    indicadores.pagamentos_recebidos.toFixed(2) + " €\n" +
                    "Valor por receber: " +
                    indicadores.valor_por_receber.toFixed(2) + " €\n\n" +
                    "Nota: este valor é calculado com IVA incluído.";
            } else if (
                perguntaNormalizada.includes("gastar") ||
                perguntaNormalizada.includes("custos") ||
                perguntaNormalizada.includes("custo")
            ) {
                resposta =
                    "ANÁLISE DOS CUSTOS\n\n" +
                    "Custos reais registados: " +
                    indicadores.custos_reais.toFixed(2) + " €\n" +
                    "Valor orçamentado sem IVA: " +
                    indicadores.valor_orcamentado_sem_iva.toFixed(2) + " €\n" +
                    "Resultado operacional estimado: " +
                    indicadores.resultado_operacional_estimado.toFixed(2) + " €.";
            } else {
                resposta =
                    "RESUMO GLOBAL DA EMPRESA\n\n" +
                    "Obras registadas: " + indicadores.total_obras + "\n" +
                    "Obras em execução: " + indicadores.obras_em_execucao + "\n" +
                    "Valor das obras sem IVA: " +
                    indicadores.valor_orcamentado_sem_iva.toFixed(2) + " €\n" +
                    "Valor total com IVA: " +
                    indicadores.valor_orcamentado_com_iva.toFixed(2) + " €\n" +
                    "Custos reais: " +
                    indicadores.custos_reais.toFixed(2) + " €\n" +
                    "Resultado operacional estimado: " +
                    indicadores.resultado_operacional_estimado.toFixed(2) + " €\n" +
                    "Margem estimada: " +
                    (indicadores.margem_estimada_percentagem === null
                        ? "Não disponível"
                        : indicadores.margem_estimada_percentagem.toFixed(2) + "%") +
                    "\nPagamentos recebidos: " +
                    indicadores.pagamentos_recebidos.toFixed(2) + " €\n" +
                    "Valor por receber: " +
                    indicadores.valor_por_receber.toFixed(2) + " €";
            }

            resposta += "\n\nOs valores são calculados com base nos registos disponíveis. O resultado é uma estimativa e não representa o lucro líquido da empresa.";

            mensagemResposta.textContent = resposta;

        } catch (erro) {
            console.error("Erro no OrçaFácil Intelligence:", erro);
            mensagemResposta.textContent =
                "Não foi possível analisar os dados. Verifica a ligação e tenta novamente.";
        } finally {
            if (intelligenceEnviar) {
                intelligenceEnviar.disabled = false;
            }

            intelligenceMensagens.scrollTop = intelligenceMensagens.scrollHeight;
        }
    }

    if (intelligenceEnviar && intelligencePergunta) {
        intelligenceEnviar.addEventListener("click", async () => {
            const pergunta = intelligencePergunta.value.trim();

            if (!pergunta) return;

            intelligencePergunta.value = "";
            await consultarIntelligence(pergunta);
        });

        intelligencePergunta.addEventListener("keydown", (evento) => {
            if (evento.key === "Enter" && !evento.shiftKey) {
                evento.preventDefault();
                intelligenceEnviar.click();
            }
        });
    }

    document.querySelectorAll(".intelligence-sugestao").forEach((botao) => {
        botao.addEventListener("click", () => {
            const pergunta = botao.dataset.pergunta || botao.textContent.trim();
            consultarIntelligence(pergunta);
        });
    });

    // ==========================================
    // INDICADORES DO ORÇAFÁCIL INTELLIGENCE
    // ==========================================

    async function atualizarPainelIntelligence() {
        const painel = document.getElementById("intelligenceIndicadores");

        if (!painel || !window.orcafacilSupabase) return;

        const elementos = {
            obras: document.getElementById("intelligenceObras"),
            valor: document.getElementById("intelligenceValorObras"),
            previstos: document.getElementById("intelligenceCustosPrevistos"),
            reais: document.getElementById("intelligenceCustosReais"),
            resultado: document.getElementById("intelligenceResultado"),
            receber: document.getElementById("intelligencePorReceber"),
            atualizado: document.getElementById("intelligenceAtualizado"),
            alertas: document.getElementById("intelligenceListaAlertas"),
            tabelaObras: document.getElementById("intelligenceTabelaObras"),
            margemNegativa: document.getElementById("intelligenceMargemNegativa"),
            margemReduzida: document.getElementById("intelligenceMargemReduzida"),
            totalRecebimentos: document.getElementById("intelligenceTotalRecebimentos"),
            totalCustosMensais: document.getElementById("intelligenceTotalCustosMensais"),
            saldoMensal: document.getElementById("intelligenceSaldoMensal"),
            graficoTesouraria: document.getElementById("intelligenceGraficoTesouraria"),
            movimentosSemData: document.getElementById("intelligenceMovimentosSemData"),
        };

        const euros = (valor) =>
            Number(valor || 0).toLocaleString("pt-PT", {
                style: "currency",
                currency: "EUR"
            });

        try {
            if (elementos.atualizado) {
                elementos.atualizado.textContent = "A atualizar...";
            }

            const { data, error } =
                await window.orcafacilSupabase.functions.invoke(
                    "orcafacil-intelligence",
                    { body: {} }
                );

            if (error) throw error;

            if (!data || !data.sucesso || !data.indicadores) {
                throw new Error(
                    data?.erro || "Não foi possível carregar os indicadores."
                );
            }

            const i = data.indicadores;

            // Atualizar alertas de margem
            const alertasMargem = data.alertas || {};

            const obrasMargemNegativa = Array.isArray(
                alertasMargem.obras_com_margem_negativa
            )
                ? alertasMargem.obras_com_margem_negativa
                : [];

            const obrasMargemReduzida = Array.isArray(
                alertasMargem.obras_com_margem_reduzida
            )
                ? alertasMargem.obras_com_margem_reduzida
                : [];

            if (elementos.margemNegativa) {
                elementos.margemNegativa.textContent =
                    obrasMargemNegativa.length;
            }

            if (elementos.margemReduzida) {
                elementos.margemReduzida.textContent =
                    obrasMargemReduzida.length;
            }


            // Análise mensal da tesouraria
            const tesouraria = data.tesouraria_mensal || {};
            const meses = Array.isArray(tesouraria.meses)
                ? tesouraria.meses
                : [];

            const totalRecebimentos = meses.reduce(
                (soma, mes) => soma + Number(mes.recebimentos || 0), 0
            );

            const totalCustosMensais = meses.reduce(
                (soma, mes) => soma + Number(mes.custos || 0), 0
            );

            const saldoMensal = totalRecebimentos - totalCustosMensais;

            if (elementos.totalRecebimentos) {
                elementos.totalRecebimentos.textContent =
                    euros(totalRecebimentos);
            }

            if (elementos.totalCustosMensais) {
                elementos.totalCustosMensais.textContent =
                    euros(totalCustosMensais);
            }

            if (elementos.saldoMensal) {
                elementos.saldoMensal.textContent = euros(saldoMensal);
                elementos.saldoMensal.style.color =
                    saldoMensal >= 0 ? "#15803d" : "#dc2626";
            }

            if (elementos.movimentosSemData) {
                const recebimentosSemData =
                    Number(tesouraria.recebimentos_sem_data || 0);

                const custosSemData =
                    Number(tesouraria.custos_sem_data || 0);

                elementos.movimentosSemData.textContent =
                    "Movimentos sem data: " +
                    Number(tesouraria.registos_recebimentos_sem_data || 0) +
                    " recebimentos (" + euros(recebimentosSemData) + ") e " +
                    Number(tesouraria.registos_custos_sem_data || 0) +
                    " custos (" + euros(custosSemData) + ").";
            }

            // Desenhar gráfico mensal
            const canvas = elementos.graficoTesouraria;

            if (canvas) {
                const ctx = canvas.getContext("2d");

                if (ctx) {
                    const largura = canvas.clientWidth || 700;
                    const altura = 280;
                    const escala = window.devicePixelRatio || 1;

                    canvas.width = largura * escala;
                    canvas.height = altura * escala;

                    ctx.setTransform(escala, 0, 0, escala, 0, 0);
                    ctx.clearRect(0, 0, largura, altura);

                    if (meses.length === 0) {
                        ctx.fillStyle = "#64748b";
                        ctx.font = "14px sans-serif";
                        ctx.textAlign = "center";
                        ctx.fillText(
                            "Ainda não existem movimentos mensais com data.",
                            largura / 2,
                            altura / 2
                        );
                    } else {
                        const margemEsquerda = 55;
                        const margemDireita = 15;
                        const margemTopo = 20;
                        const margemBase = 45;

                        const areaLargura =
                            largura - margemEsquerda - margemDireita;

                        const areaAltura =
                            altura - margemTopo - margemBase;

                        const valores = meses.flatMap(m => [
                            Number(m.recebimentos || 0),
                            Number(m.custos || 0),
                            Number(m.saldo || 0)
                        ]);

                        const maximo = Math.max(1, ...valores);
                        const minimo = Math.min(0, ...valores);
                        const amplitude = maximo - minimo || 1;

                        const y = valor =>
                            margemTopo +
                            ((maximo - valor) / amplitude) * areaAltura;

                        const linhaZero = y(0);

                        ctx.strokeStyle = "#cbd5e1";
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        ctx.moveTo(margemEsquerda, linhaZero);
                        ctx.lineTo(largura - margemDireita, linhaZero);
                        ctx.stroke();

                        const grupoLargura = areaLargura / meses.length;
                        const barraLargura = Math.min(
                            18,
                            grupoLargura / 5
                        );

                        meses.forEach((mes, indice) => {
                            const centro =
                                margemEsquerda +
                                grupoLargura * (indice + 0.5);

                            const series = [
                                {
                                    valor: Number(mes.recebimentos || 0),
                                    cor: "#2563eb",
                                    deslocamento: -barraLargura - 2
                                },
                                {
                                    valor: Number(mes.custos || 0),
                                    cor: "#f59e0b",
                                    deslocamento: 0
                                },
                                {
                                    valor: Number(mes.saldo || 0),
                                    cor: "#16a34a",
                                    deslocamento: barraLargura + 2
                                }
                            ];

                            series.forEach(serie => {
                                const topo = y(Math.max(0, serie.valor));
                                const fundo = y(Math.min(0, serie.valor));

                                ctx.fillStyle = serie.cor;
                                ctx.fillRect(
                                    centro + serie.deslocamento -
                                    barraLargura / 2,
                                    topo,
                                    barraLargura,
                                    Math.max(1, fundo - topo)
                                );
                            });

                            ctx.fillStyle = "#475569";
                            ctx.font = "11px sans-serif";
                            ctx.textAlign = "center";
                            ctx.fillText(
                                mes.mes,
                                centro,
                                altura - 18
                            );
                        });

                        ctx.textAlign = "left";
                        ctx.font = "11px sans-serif";

                        const legenda = [
                            ["#2563eb", "Recebimentos"],
                            ["#f59e0b", "Custos"],
                            ["#16a34a", "Saldo"]
                        ];

                        legenda.forEach((item, indice) => {
                            const x = margemEsquerda + indice * 125;

                            ctx.fillStyle = item[0];
                            ctx.fillRect(x, 2, 9, 9);

                            ctx.fillStyle = "#475569";
                            ctx.fillText(item[1], x + 14, 11);
                        });
                    }
                }
            }


            if (elementos.obras) {
                elementos.obras.textContent = i.obras_em_execucao;
            }

            if (elementos.valor) {
                elementos.valor.textContent =
                    euros(i.valor_orcamentado_com_iva);
            }

            if (elementos.previstos) {
                elementos.previstos.textContent =
                    euros(i.custos_previstos);
            }

            if (elementos.reais) {
                elementos.reais.textContent =
                    euros(i.custos_reais);
            }

            if (elementos.resultado) {
                elementos.resultado.textContent =
                    euros(i.resultado_operacional_estimado);
            }

            if (elementos.receber) {
                elementos.receber.textContent =
                    euros(i.valor_por_receber);
            }

            if (elementos.atualizado) {
                elementos.atualizado.textContent =
                    "Dados atualizados";
            }
            // Apresentar rentabilidade individual das obras.
            if (elementos.tabelaObras) {
                elementos.tabelaObras.replaceChildren();

                const obras = Array.isArray(data.obras) ? data.obras : [];

                if (obras.length === 0) {
                    const linha = document.createElement("tr");
                    const celula = document.createElement("td");

                    celula.colSpan = 5;
                    celula.textContent = "Não existem obras registadas.";

                    linha.appendChild(celula);
                    elementos.tabelaObras.appendChild(linha);
                } else {
                    obras.forEach((obra) => {
                        const linha = document.createElement("tr");

                        const margem = obra.margem_estimada_percentagem;
                        const resultado = Number(obra.resultado_estimado || 0);

                        let classeMargem = "margem-positiva";
                        let textoMargem = "Rentável";

                        if (resultado < 0) {
                            classeMargem = "margem-negativa";
                            textoMargem = "Prejuízo";
                        } else if (margem !== null && margem < 15) {
                            classeMargem = "margem-reduzida";
                            textoMargem = "Margem reduzida";
                        }


                        const desvio = obra.desvio_custos;

                        const valores = [
                            obra.numero || "Sem número",
                            euros(obra.valor_sem_iva),
                            obra.custo_previsto === null ||
                                obra.custo_previsto === undefined
                                ? "Sem previsão"
                                : euros(obra.custo_previsto),
                            euros(obra.custos_reais),
                            desvio === null || desvio === undefined
                                ? "—"
                                : (desvio > 0 ? "+" : "") + euros(desvio),
                            euros(resultado),
                            margem === null || margem === undefined
                                ? "Sem dados"
                                : Number(margem).toFixed(1).replace(".", ",") + "%"
                        ];

                        valores.forEach((valor, indice) => {
                            const celula = document.createElement("td");
                            celula.textContent = valor;

                            if (indice === 6) {
                                celula.classList.add(classeMargem);
                                celula.title = textoMargem;
                            }

                            if (indice === 4 && desvio !== null && desvio !== undefined) {
                                if (desvio > 0) {
                                    celula.classList.add("desvio-positivo");
                                    celula.title = "Custos acima do previsto";
                                } else if (desvio < 0) {
                                    celula.classList.add("desvio-negativo");
                                    celula.title = "Custos abaixo do previsto";
                                }
                            }

                            linha.appendChild(celula);
                        });

                        elementos.tabelaObras.appendChild(linha);


                        elementos.tabelaObras.appendChild(linha);
                    });
                }
            }
            // Apresentar alertas.
            if (elementos.alertas) {
                elementos.alertas.replaceChildren();

                const alertasDesvio =
                    data.alertas?.obras_com_desvio_de_custos || [];

                const alertasPrejuizo =
                    data.alertas?.obras_com_custo_superior_ao_valor_orcamentado || [];

                if (
                    alertasDesvio.length === 0 &&
                    alertasPrejuizo.length === 0
                ) {
                    const mensagem = document.createElement("p");
                    mensagem.textContent =
                        "Não existem alertas de custos nas obras analisadas.";
                    elementos.alertas.appendChild(mensagem);
                } else {
                    alertasDesvio.forEach((obra) => {
                        const aviso = document.createElement("p");
                        aviso.textContent =
                            "Desvio de custos — " + obra.numero +
                            ": custos acima do previsto em " +
                            euros(obra.desvio) + ".";
                        elementos.alertas.appendChild(aviso);
                    });

                    alertasPrejuizo.forEach((obra) => {
                        const aviso = document.createElement("p");
                        aviso.textContent =
                            "Risco de prejuízo — " + obra.numero +
                            ": resultado estimado de " +
                            euros(obra.diferenca) + ".";
                        elementos.alertas.appendChild(aviso);
                    });
                }
            }

        } catch (erro) {
            console.error(
                "Erro ao atualizar o painel Intelligence:",
                erro
            );

            if (elementos.atualizado) {
                elementos.atualizado.textContent =
                    "Não foi possível atualizar";
            }

            if (elementos.alertas) {
                elementos.alertas.textContent =
                    "Não foi possível carregar os alertas.";
            }
        }
    }

    // Atualizar quando o utilizador abre o Intelligence.
    document.querySelectorAll('.nav-item[data-seccao="intelligence"]')
        .forEach((botao) => {
            botao.addEventListener("click", () => {
                atualizarPainelIntelligence();
            });
        });

    // Atualização inicial, caso o painel já esteja visível.
    if (
        document.getElementById("painelIntelligence") &&
        !document.getElementById("painelIntelligence").hidden
    ) {
        atualizarPainelIntelligence();
    }

    // Fim da aplicação
})();
