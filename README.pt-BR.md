# Black Cherry Gestão

Sistema de estoque e vendas da Black Cherry Fitwear, loja de roupa fitness onde trabalhei. A equipe registra a venda no computador ou no celular, e a dona acompanha o lucro, as peças paradas e os clientes.

[English version](README.md) · [Meu portfólio](https://gildo.duochunk.com.br/)

![Tela inicial da dona, com as vendas de hoje, o resultado do mês e o estoque atual](screens/home-owner.png)

> **Este repositório é uma vitrine.** O código é privado porque o sistema foi feito para uma loja de verdade. Todos os nomes, telefones e valores das telas são inventados.

| | |
|---|---|
| **Minha parte** | Tudo, do banco às telas |
| **Situação** | Em teste, antes de ir para a loja |
| **Feito com** | React, TypeScript, Vite, Supabase (PostgreSQL) |
| **Testado com** | Vitest, PGlite, Playwright |

## O que ele faz

- **Vendas:** busca por nome, cor, tamanho ou código de barras, com troca e devolução.
- **Estoque:** cada cor e tamanho é contado separadamente, e toda mudança fica registrada.
- **Financeiro:** faturamento, custo, taxas da maquininha, despesas e lucro de qualquer período.
- **Clientes:** histórico de compras, aniversários e quem não compra há algum tempo.
- **Relatórios:** exportação para Excel, CSV e PDF.
- **Backup:** download manual ou cópia diária no Google Drive.

## Decisões que valem uma explicação

### Só a dona vê o custo

Quem vende não pode ver custo nem lucro. Esconder na tela não bastava, porque os dados ainda chegariam ao navegador. A segurança por linha do PostgreSQL filtra linhas, não colunas, então coloquei o custo em tabelas separadas, que só a dona consegue ler.

Esta é a mesma tela inicial, vista por uma vendedora:

![Tela inicial da vendedora, sem custo, lucro nem o menu Financeiro](screens/home-salesperson.png)

### Duas vendas não levam a mesma última peça

O estoque só muda por funções do banco. Cada uma trava a linha da peça antes de conferir a quantidade. Se duas vendas disputam a última peça, uma passa e a outra recebe o aviso de estoque insuficiente.

### Nenhum centavo some

O dinheiro é guardado em centavos inteiros, nunca com casas decimais. Quando a venda tem desconto, ele é repartido entre as peças de forma que o total dos relatórios bata com o Financeiro.

### Venda antiga não muda de valor

Cada venda guarda uma cópia do nome, do preço e do custo da peça. Mudar um preço hoje não altera o lucro do mês passado.

### Apagar um cliente não apaga as vendas

Ao apagar um cliente, os dados pessoais somem e as vendas ficam, sem nome. Assim, o resultado da loja continua certo. O sistema nunca pede CPF.

## Mais telas

| Peças | Financeiro |
|---|---|
| ![Catálogo de peças](screens/products.png) | ![Tela do Financeiro](screens/finance.png) |

| Início | Nova venda | Peças |
|---|---|---|
| ![Início no celular](screens/mobile-home.png) | ![Nova venda no celular](screens/mobile-sale.png) | ![Peças no celular](screens/mobile-products.png) |

## Como eu testo

- Os testes do banco rodam as migrações reais num PostgreSQL embutido, incluindo as regras de acesso.
- Um script abre o app no Chrome, visita as telas como dona e como vendedora, em tamanho de computador e de celular, e passa pelos fluxos principais.

Programo com ajuda de IA e confiro o resultado com testes automáticos.

## Contato

Sou Gildo Neto, estudante de Ciência da Computação em João Pessoa, e procuro estágio em desenvolvimento. Fale comigo pelo [LinkedIn](https://www.linkedin.com/in/gildo-neto-7b9674351).
