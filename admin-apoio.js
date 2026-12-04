
"use strict";

(() => {
    // Cliente Supabase exclusivo da administração
    const adminSupabase = window.supabase.createClient(
        "https://obfjrrnrcagwjfgajyzy.supabase.co",
        "sb_publishable_h8W5cAKJthJlTQz56Jlatw_-2u18MsV",
        {
            auth: {
                storageKey: "orcafacil-admin-auth",
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            }
        }
    );

    const login = document.getElementById("loginAdmin");
    const formulario = document.getElementById("formLoginAdmin");
    const email = document.getElementById("emailAdmin");
    const password = document.getElementById("passwordAdmin");
    const mensagemLogin = document.getElementById("mensagemLoginAdmin");

    const painel = document.getElementById("painelAdminApoio");
    const lista = document.getElementById("listaPedidosApoio");
    const mensagem = document.getElementById("mensagemAdminApoio");
    const botaoSair = document.getElementById("btnSairAdmin");

    const estados = ["pendente", "em tratamento", "resolvido"];

    let canalPedidos = null;
    let novosPedidos = 0;
    const historicosPedidos = new Map();
    const resumoPedidos = document.createElement("div");
    resumoPedidos.className = "resumo-pedidos";

    painel.insertBefore(resumoPedidos, lista);

    // Criar área de notificações
    const notificacoes = document.createElement("div");
    notificacoes.className = "notificacao-pedidos";
    notificacoes.setAttribute("role", "status");
    notificacoes.textContent = "Novos pedidos: 0";

    painel.prepend(notificacoes);

    function atualizarNotificacoes() {
        notificacoes.textContent =
            `Novos pedidos desde que abriste o painel: ${novosPedidos}`;
    }

    function mostrarMensagem(texto) {
        mensagem.textContent = texto;
    }

    function criarElemento(tag, texto, classe) {
        const elemento = document.createElement(tag);
        elemento.textContent = texto;

        if (classe) {
            elemento.className = classe;
        }

        return elemento;
    }


    function mostrarLogin() {
        if (login) {
            login.hidden = false;
        }

        if (painel) {
            painel.hidden = true;
        }
    }


    function mostrarPainel() {
        login.hidden = true;
        painel.hidden = false;
    }


    async function carregarMensagensPedido(pedidoId, elemento) {
        elemento.replaceChildren(
            criarElemento("p", "A carregar histórico...")
        );

        try {
            const { data, error } = await adminSupabase
                .from("orcafacil_mensagens_apoio")
                .select("id, remetente, mensagem, created_at")
                .eq("pedido_id", pedidoId)
                .order("created_at", { ascending: true });

            if (error) throw error;

            elemento.replaceChildren();

            if (!data || data.length === 0) {
                elemento.append(
                    criarElemento("p", "Ainda não existem mensagens.")
                );
                return;
            }

            data.forEach((item) => {
                const mensagem = document.createElement("div");
                mensagem.className = `mensagem-historico ${item.remetente}`;

                const autor = criarElemento(
                    "strong",
                    item.remetente === "admin"
                        ? "Administração"
                        : "Cliente"
                );

                const texto = criarElemento("p", item.mensagem);

                const dataMensagem = criarElemento(
                    "small",
                    new Date(item.created_at).toLocaleString("pt-PT")
                );

                mensagem.append(autor, texto, dataMensagem);
                elemento.append(mensagem);
            });

        } catch (error) {
            console.error("Erro ao carregar histórico:", error);

            elemento.replaceChildren(
                criarElemento("p", "Não foi possível carregar o histórico.")
            );
        }
    }

    async function carregarPedidos() {
        lista.replaceChildren(
            criarElemento("p", "A carregar pedidos...")
        );

        const { data, error } = await adminSupabase
            .from("orcafacil_pedidos_apoio")
            .select("id, nome, email, assunto, mensagem, estado, created_at")
            .order("created_at", { ascending: false });

        if (error) {
            console.error("Erro ao carregar pedidos:", error);
            lista.replaceChildren(
                criarElemento("p", "Não foi possível carregar os pedidos.")
            );
            return;
        }

        lista.replaceChildren();

        const pendentes = data.filter(
            pedido => pedido.estado === "pendente"
        ).length;

        const emTratamento = data.filter(
            pedido => pedido.estado === "em tratamento"
        ).length;

        const resolvidos = data.filter(
            pedido => pedido.estado === "resolvido"
        ).length;

        resumoPedidos.replaceChildren();

        [
            { titulo: "Pendentes", valor: pendentes },
            { titulo: "Em tratamento", valor: emTratamento },
            { titulo: "Resolvidos", valor: resolvidos }
        ].forEach(item => {
            const cartao = document.createElement("div");
            cartao.className = "resumo-pedido";

            cartao.append(
                criarElemento("strong", String(item.valor)),
                criarElemento("span", item.titulo)
            );

            resumoPedidos.append(cartao);
        });

        if (!data || data.length === 0) {
            lista.append(
                criarElemento("p", "Ainda não existem pedidos de apoio.")
            );
            return;
        }

        data.forEach((pedido) => {
            const cartao = document.createElement("article");
            cartao.className = "pedido-apoio";
            // Histórico da conversa
            const tituloHistorico = criarElemento(
                "h4",
                "Histórico da conversa"
            );

            const historico = document.createElement("div");
            historico.className = "historico-conversa";
            historicosPedidos.set(pedido.id, historico);
            cartao.append(tituloHistorico, historico);

            // Carregar mensagens deste pedido
            carregarMensagensPedido(pedido.id, historico);
            const dataPedido = new Date(
                pedido.created_at
            ).toLocaleString("pt-PT");

            cartao.append(
                criarElemento("h3", pedido.assunto),
                criarElemento("p", `Nome: ${pedido.nome}`),
                criarElemento("p", `Email: ${pedido.email}`),
                criarElemento("p", `Data: ${dataPedido}`),
                criarElemento("p", `Mensagem: ${pedido.mensagem}`)
            );

            const linhaEstado = document.createElement("div");

            const label = criarElemento("label", "Estado: ");
            const seletor = document.createElement("select");

            seletor.setAttribute("aria-label", "Estado do pedido");

            estados.forEach((estado) => {
                const opcao = document.createElement("option");
                opcao.value = estado;
                opcao.textContent = estado;
                seletor.append(opcao);
            });

            seletor.value = estados.includes(pedido.estado)
                ? pedido.estado
                : "pendente";

            const botao = document.createElement("button");
            botao.type = "button";
            botao.textContent = "Guardar estado";
            botao.className = "principal";

            botao.addEventListener("click", async () => {
                botao.disabled = true;
                botao.textContent = "A guardar...";

                const { error: erroAtualizacao } = await adminSupabase
                    .from("orcafacil_pedidos_apoio")
                    .update({ estado: seletor.value })
                    .eq("id", pedido.id);

                if (erroAtualizacao) {
                    console.error(erroAtualizacao);
                    mostrarMensagem("Não foi possível atualizar o estado.");
                } else {
                    mostrarMensagem("Estado atualizado com sucesso!");
                    await carregarPedidos();
                }

                botao.disabled = false;
                botao.textContent = "Guardar estado";
            });

            // Gerar link privado para o cliente
            const botaoLink = document.createElement("button");
            botaoLink.type = "button";
            botaoLink.textContent = "Gerar link privado";
            botaoLink.className = "secundario";

            const campoLink = document.createElement("input");
            campoLink.type = "text";
            campoLink.readOnly = true;
            campoLink.placeholder = "O link privado aparecerá aqui";

            botaoLink.addEventListener("click", async () => {
                botaoLink.disabled = true;
                botaoLink.textContent = "A gerar...";

                try {
                    const { data, error } = await adminSupabase.rpc(
                        "orcafacil_gerar_link_conversa",
                        { p_pedido_id: pedido.id }
                    );

                    if (error) throw error;

                    const link = new URL(
                        "cliente-conversa.html",
                        window.location.href
                    );

                    link.searchParams.set("token", data);
                    campoLink.value = link.href;

                    mostrarMensagem("Link privado gerado com sucesso!");

                } catch (error) {
                    console.error("Erro ao gerar link:", error);
                    mostrarMensagem("Não foi possível gerar o link privado.");
                } finally {
                    botaoLink.disabled = false;
                    botaoLink.textContent = "Gerar link privado";
                }
            });

            cartao.append(
                criarElemento("h4", "Acesso privado do cliente"),
                botaoLink,
                campoLink
            );
            const areaResposta = document.createElement("textarea");
            areaResposta.placeholder = "Escreve aqui a resposta ao cliente...";
            areaResposta.maxLength = 5000;
            areaResposta.rows = 4;

            const botaoResposta = document.createElement("button");
            botaoResposta.type = "button";
            botaoResposta.textContent = "Enviar resposta";
            botaoResposta.className = "principal";

            botaoResposta.addEventListener("click", async () => {
                const texto = areaResposta.value.trim();

                if (!texto) {
                    mostrarMensagem("Escreve uma resposta antes de enviar.");
                    return;
                }

                botaoResposta.disabled = true;
                botaoResposta.textContent = "A enviar...";

                try {
                    const { error } = await adminSupabase
                        .from("orcafacil_mensagens_apoio")
                        .insert([{
                            pedido_id: pedido.id,
                            remetente: "admin",
                            mensagem: texto
                        }]);

                    if (error) throw error;

                    areaResposta.value = "";

                    await carregarMensagensPedido(pedido.id, historico);

                    mostrarMensagem("Resposta guardada com sucesso!");

                } catch (error) {
                    console.error("Erro ao enviar resposta:", error);
                    mostrarMensagem("Não foi possível enviar a resposta.");
                } finally {
                    botaoResposta.disabled = false;
                    botaoResposta.textContent = "Enviar resposta";
                }
            });

            cartao.append(
                criarElemento("h4", "Responder ao cliente"),
                areaResposta,
                botaoResposta
            );
            linhaEstado.append(label, seletor, botao);
            cartao.append(linhaEstado);
            lista.append(cartao);
        });
    }

    // Receber novos pedidos em tempo real
    function ativarNotificacoes() {
        if (canalPedidos) {
            return;
        }

        canalPedidos = adminSupabase
            .channel("notificacoes-pedidos-apoio")
            .on(
                "postgres_changes",
                {
                    event: "INSERT",
                    schema: "public",
                    table: "orcafacil_pedidos_apoio"
                },
                async (payload) => {
                    console.log("Novo pedido recebido:", payload.new);

                    novosPedidos++;
                    atualizarNotificacoes();

                    mostrarMensagem(
                        "Recebeste um novo pedido de apoio!"
                    );

                    await carregarPedidos();
                }
            )

            .on(
                "postgres_changes",
                {
                    event: "INSERT",
                    schema: "public",
                    table: "orcafacil_mensagens_apoio"
                },
                async (payload) => {
                    console.log("NOVA MENSAGEM RECEBIDA:", payload.new);
                    const pedidoId = payload.new.pedido_id;
                    const historico = historicosPedidos.get(pedidoId);

                    if (historico) {
                        await carregarMensagensPedido(pedidoId, historico);
                        mostrarMensagem("Recebeste uma nova mensagem numa conversa!");
                    }
                }
            )

            .subscribe((status) => {
                console.log("Estado das notificações:", status);

                if (status === "CHANNEL_ERROR") {
                    mostrarMensagem(
                        "Não foi possível ligar às notificações em tempo real."
                    );
                }
            });
    }

    async function desativarNotificacoes() {
        if (canalPedidos) {
            await adminSupabase.removeChannel(canalPedidos);
            canalPedidos = null;
        }
    }

    async function verificarAdministrador() {
        
        // Só executar na página de administração
        if (!login || !painel || !formulario || !mensagemLogin) {
            return;
        }
        mostrarLogin();

        const { data: sessaoDados, error: erroSessao } =
            await adminSupabase.auth.getSession();

        if (erroSessao || !sessaoDados.session) {
            mensagemLogin.textContent = "";
            return;
        }

        const { data, error } = await adminSupabase.rpc(
            "orcafacil_e_admin"
        );

        if (error || data !== true) {
            await adminSupabase.auth.signOut();
            mensagemLogin.textContent =
                "Esta conta não tem permissões de administrador.";
            return;
        }

        mostrarPainel();
        mensagemLogin.textContent = "";
        mostrarMensagem("");

        novosPedidos = 0;
        atualizarNotificacoes();

        await carregarPedidos();
        ativarNotificacoes();
    }


    if (formulario) {

        formulario.addEventListener("submit", async (event) => {
            event.preventDefault();

            const botao = formulario.querySelector('button[type="submit"]');

            botao.disabled = true;
            botao.textContent = "A autenticar...";
            mensagemLogin.textContent = "";

            try {
                const { error } = await adminSupabase.auth.signInWithPassword({
                    email: email.value.trim(),
                    password: password.value
                });

                if (error) {
                    throw error;
                }

                await verificarAdministrador();

            } catch (error) {
                console.error("Erro de autenticação:", error);
                mensagemLogin.textContent =
                    "Email ou palavra-passe inválidos.";
            } finally {
                botao.disabled = false;
                botao.textContent = "Entrar na administração";
                password.value = "";
            }
        });

    }



    if (botaoSair) {

        botaoSair.addEventListener("click", async () => {
            await desativarNotificacoes();
            await adminSupabase.auth.signOut();

            mostrarLogin();

            if (formulario) {
                formulario.reset();
            }

            mensagemLogin.textContent = "Sessão terminada.";
        });

    }


    verificarAdministrador();
})();
