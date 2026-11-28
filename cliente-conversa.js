
"use strict";

(() => {
    const supabase = window.orcafacilSupabase;

    const estado = document.getElementById("estadoConversa");
    const lista = document.getElementById("mensagensConversa");
    const formulario = document.getElementById("formMensagemCliente");
    const campoMensagem = document.getElementById("textoMensagemCliente");

    const parametros = new URLSearchParams(window.location.search);
    const token = parametros.get("token");

    if (!supabase || !estado || !lista || !formulario || !campoMensagem) {
        console.error("OrçaFácil: elementos ou ligação Supabase não encontrados.");
        return;
    }

    if (!token) {
        estado.textContent = "Link de acesso inválido.";
        return;
    }

    // Retirar o token do endereço visível depois de o guardar em memória.
    window.history.replaceState({}, document.title, window.location.pathname);

    async function carregarConversa() {
        estado.textContent = "A validar o acesso...";

        try {
            const { data: valido, error: erroValidacao } = await supabase.rpc(
                "orcafacil_validar_link_conversa",
                { p_token: token }
            );

            if (erroValidacao) throw erroValidacao;

            if (valido !== true) {
                estado.textContent = "Este link é inválido ou expirou.";
                formulario.hidden = true;
                return;
            }

            const { data, error } = await supabase.rpc(
                "orcafacil_consultar_conversa",
                { p_token: token }
            );

            if (error) throw error;

            lista.replaceChildren();

            if (!data || data.length === 0) {
                lista.textContent = "Ainda não existem mensagens nesta conversa.";
            } else {
                data.forEach((item) => {
                    const mensagem = document.createElement("article");
                    mensagem.className = "mensagem-conversa";

                    const remetente = document.createElement("strong");
                    remetente.textContent =
                        item.remetente === "admin"
                            ? "Apoio OrçaFácil"
                            : "Cliente";

                    const texto = document.createElement("p");
                    texto.textContent = item.mensagem;

                    const dataMensagem = document.createElement("small");
                    dataMensagem.textContent = new Date(
                        item.created_at
                    ).toLocaleString("pt-PT");

                    mensagem.append(remetente, texto, dataMensagem);
                    lista.append(mensagem);
                });
            }

            estado.textContent = "Conversa privada";
            formulario.hidden = false;

        } catch (error) {
            console.error("Erro ao carregar conversa:", error);
            estado.textContent = "Não foi possível carregar a conversa.";
            formulario.hidden = true;
        }
    }

    formulario.addEventListener("submit", async (event) => {
        event.preventDefault();

        const texto = campoMensagem.value.trim();

        if (!texto) return;

        const botao = formulario.querySelector('button[type="submit"]');
        botao.disabled = true;
        botao.textContent = "A enviar...";

        try {
            const { data, error } = await supabase.rpc(
                "orcafacil_enviar_mensagem_cliente",
                {
                    p_token: token,
                    p_mensagem: texto
                }
            );

            if (error) throw error;

            if (data !== true) {
                throw new Error("Link inválido ou expirado.");
            }

            campoMensagem.value = "";
            await carregarConversa();

        } catch (error) {
            console.error("Erro ao enviar mensagem:", error);
            estado.textContent =
                "Não foi possível enviar. Verifica se o link continua válido.";
        } finally {
            botao.disabled = false;
            botao.textContent = "Enviar mensagem";
        }
    });

    carregarConversa();
})();
