
"use strict";

(() => {
    const supabase = window.orcafacilSupabase;

    const formulario = document.getElementById("formApoio");
    const mensagemEstado = document.getElementById("mensagemApoio");

    if (!formulario || !supabase) {
        console.error("OrçaFácil: formulário ou ligação Supabase não encontrados.");
        return;
    }

    formulario.addEventListener("submit", async (event) => {
        event.preventDefault();

        const botao = formulario.querySelector('button[type="submit"]');

        const pedido = {
            nome: document.getElementById("apoioNome").value.trim(),
            email: document.getElementById("apoioEmail").value.trim(),
            assunto: document.getElementById("apoioAssunto").value.trim(),
            mensagem: document.getElementById("apoioMensagem").value.trim()
        };

        if (!pedido.nome || !pedido.email ||
            !pedido.assunto || !pedido.mensagem) {
            mensagemEstado.textContent = "Preenche todos os campos.";
            return;
        }

        botao.disabled = true;
        botao.textContent = "A enviar...";
        mensagemEstado.textContent = "";

        try {
            const { error } = await supabase
                .from("orcafacil_pedidos_apoio")
                .insert([pedido]);

            if (error) throw error;

            mensagemEstado.textContent =
                "Pedido enviado com sucesso! Obrigado pelo contacto.";

            formulario.reset();

        } catch (error) {
            console.error("Erro ao enviar pedido:", error);
            mensagemEstado.textContent =
                "Não foi possível enviar o pedido. Tenta novamente.";
        } finally {
            botao.disabled = false;
            botao.textContent = "Enviar pedido de apoio";
        }
    });
})();
