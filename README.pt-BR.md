<img src="art/hero-pt.svg" width="100%" alt="Banner animado. Uma arara de roupas passa por um leitor de código de barras: antes dele, cada peça é um desenho em linhas com o código e o estoque de cada tamanho; depois, a mesma peça aparece em cores, com etiqueta de preço. O texto diz: Do cabide ao caixa. Estoque, vendas e financeiro de uma loja de moda fitness.">

# Black Cherry Gestão

Uma legging desta loja vem em três cores e quatro tamanhos. Para o estoque, são doze coisas diferentes, cada uma com a sua contagem e o seu código de barras. Este sistema cuida de todas elas. A equipe registra a venda no computador ou no celular, e a dona acompanha o lucro, as peças paradas e os clientes.

Trabalhei na Black Cherry Fitwear, uma loja de roupa fitness, e fiz este sistema para ela.

[Read in English](README.md) | [Meu portfólio](https://gildo.duochunk.com.br/)

> [!NOTE]
> Este repositório é uma vitrine. O código é privado porque o sistema foi feito para uma loja de verdade. Tudo aqui foi gravado na versão de demonstração, então todos os nomes, telefones e valores são inventados.

<table>
  <tr><td><b>Situação</b></td><td>Versão 2.26, em teste antes de ir para a loja</td></tr>
  <tr><td><b>Minha parte</b></td><td>Tudo, do banco às telas</td></tr>
  <tr><td><b>Feito com</b></td><td>React 19, TypeScript, Vite, Supabase (PostgreSQL, login e fotos), Cloudflare Pages</td></tr>
  <tr><td><b>Testado com</b></td><td>Vitest, PGlite, Playwright</td></tr>
</table>

## Duas pessoas vendem a última jaqueta

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="art/last-piece-pt-still.webp">
  <img src="art/last-piece-pt.webp" width="100%" alt="Dois celulares lado a lado. Marina vende uma jaqueta pelo Instagram e Bia vende a mesma jaqueta no balcão. Bia confirma primeiro e fica com a venda número 73. Quando Marina confirma, o app tira a jaqueta da venda dela e avisa que esgotou.">
</picture>
</p>

Sobrou uma jaqueta corta-vento preta, tamanho GG. Marina, a dona, está vendendo a jaqueta para alguém do Instagram. No balcão, Bia atende uma cliente que quer a mesma. Bia confirma primeiro. Quando Marina confirma, o banco recusa, e o app tira a jaqueta da venda dela e explica o motivo.

A venda é uma função só, dentro do PostgreSQL. Ela trava as linhas das peças vendidas, sempre na mesma ordem, confere o estoque e só então grava. Se uma peça falhar, nada daquela venda é salvo.

## Conteúdo

1. [Uma venda do começo ao fim](#uma-venda-do-começo-ao-fim)
2. [O que tem nele](#o-que-tem-nele)
3. [Quem vê o quê](#quem-vê-o-quê)
4. [Como é feito](#como-é-feito)
5. [Quando a internet cai no meio da venda](#quando-a-internet-cai-no-meio-da-venda)
6. [Detalhes que deram trabalho](#detalhes-que-deram-trabalho)
7. [Como eu testo](#como-eu-testo)
8. [De programa de computador a app na web](#de-programa-de-computador-a-app-na-web)
9. [Em números](#em-números)
10. [Limites](#limites)
11. [Contato](#contato)

## Uma venda do começo ao fim

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="art/sale-still.webp">
  <img src="art/sale.webp" width="100%" alt="Gravação de uma venda no computador: um código de barras adiciona uma legging, a busca adiciona um top, depois entram o desconto, o Pix e a cliente. A venda é salva e a tela inicial mostra o novo total do dia.">
</picture>
</p>

A primeira peça entra pelo código de barras, do jeito que um leitor faz: digita o código e aperta Enter. A segunda aparece digitando um pedaço do nome. Depois vêm o desconto, o Pix e a cliente. De volta ao Início, o total do dia já conta a venda.

Tem coisa que não aparece na gravação:

- A venda em andamento fica guardada no aparelho. Fechar a aba sem querer não perde nada.
- A taxa da maquininha é calculada pelo banco, por forma de pagamento e número de parcelas.
- Cada venda guarda uma cópia do nome, do preço e do custo da peça. Mudar um preço hoje não altera o lucro do mês passado.

## O que tem nele

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="screens/home.webp" alt="Tela inicial da dona"><br>
      <b>Início.</b> As vendas de hoje por forma de pagamento e o mês até agora. O que o estoque renderia fica à parte, num quadro tracejado, porque ainda não é dinheiro.
    </td>
    <td width="50%" valign="top">
      <img src="screens/catalog.webp" alt="Catálogo de peças"><br>
      <b>Peças.</b> Busca por nome, código, cor ou tamanho. Tem filtro para estoque baixo, esgotadas e peças que pararam de vender.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="screens/finance.webp" alt="Tela do Financeiro"><br>
      <b>Financeiro.</b> Faturamento, custo, taxas, despesas e lucro de qualquer período. O quadro da direita explica por que o lucro não bate com o caixa: comprar mercadoria tira dinheiro, mas só pesa no lucro quando a peça é vendida.
    </td>
    <td valign="top">
      <img src="screens/stock-log.webp" alt="Movimentações do estoque"><br>
      <b>Movimentações.</b> Tudo que entrou e saiu, com o motivo e quem fez. Ninguém consegue editar essa lista, nem a dona.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="screens/customer.webp" alt="Ficha de uma cliente"><br>
      <b>Clientes.</b> O que ela comprou, os tamanhos que mais leva e quanto gasta por compra. Outra tela mostra aniversários, quem compra mais e quem sumiu.
    </td>
    <td valign="top">
      <img src="screens/reports.webp" alt="Tela de relatórios"><br>
      <b>Relatórios.</b> Vendas, financeiro, estoque e clientes em Excel, CSV ou PDF, mais uma lista impressa para contar o estoque à mão.
    </td>
  </tr>
</table>

Troca também entra. A cliente devolve uma peça, leva outra, e o app calcula quem paga a diferença, usando o que ela pagou de verdade depois do desconto.

## Quem vê o quê

<img src="screens/roles-pt.webp" width="100%" alt="A mesma legging em dois celulares. A dona vê preço, custo, lucro por peça, margem e o valor do estoque pelo custo. A vendedora vê o preço e o estoque.">

É a mesma legging nos dois celulares.

| | Dona | Vendedora |
|---|---|---|
| Peças, preços e estoque | Sim | Sim |
| Custo, lucro e margem | Sim | Nem chega ao aparelho dela |
| Vendas | Todas | As dela, dos últimos 30 dias |
| WhatsApp da cliente | Número inteiro | `(11) 9••••-4321` |
| Procurar cliente | A lista toda | Precisa de 3 letras e mostra até 8 nomes |
| Trocas | De qualquer venda | De vendas dos últimos 30 dias |
| Devolver dinheiro, cancelar venda, mudar preço | Sim | Não |
| Financeiro, relatórios e configurações | Sim | Não |

Esconder o custo na tela ainda mandaria o número para o navegador, e qualquer pessoa abre as ferramentas de desenvolvedor e lê. A segurança por linha do PostgreSQL decide quais linhas cada pessoa pode ler, e o custo era uma coluna. Por isso ele foi para tabelas próprias, que só o login da dona abre.

## Como é feito

```mermaid
flowchart TB
    subgraph device["Computador ou celular"]
        app["App em React, instalável (PWA)<br/>abre como dona ou vendedora"]
        photos["Preparo das fotos<br/>gira, reduz, abre HEIC"]
        app --> photos
    end
    subgraph supabase["Supabase"]
        rules["Funções do PostgreSQL<br/>vender, trocar, contar, relatar"]
        tables[("20 tabelas com<br/>segurança por linha")]
        storage[("Fotos")]
        rules --> tables
    end
    drive["Google Drive da dona"]

    app -->|"toda mudança de estoque"| rules
    app -->|"lê o que o papel permite"| tables
    photos --> storage
    rules -->|"um backup por noite"| drive
```

As telas ficam no React e as regras ficam no banco. Vender, trocar e contar estoque são funções do PostgreSQL, e nenhum login escreve direto no estoque. Um erro na tela não consegue pular a conferência.

O dinheiro é guardado em centavos inteiros. Uma devolução feita às 22h30 conta naquele mesmo dia, porque as datas seguem o horário de São Paulo e não o do servidor.

## Quando a internet cai no meio da venda

O pior momento para perder a conexão é logo depois de o banco salvar a venda e logo antes de o celular ficar sabendo. A vendedora vê um erro e toca no botão de novo.

```mermaid
sequenceDiagram
    participant P as Celular da vendedora
    participant D as Banco
    P->>D: Venda com a chave 7f3a
    Note over D: Trava as peças, confere o estoque,<br/>grava a venda e a chave
    D--xP: "Venda nº 73" se perde
    Note over P: Mostra o erro.<br/>A venda continua no celular
    P->>D: Mesma venda, mesma chave 7f3a
    Note over D: Esta chave já foi usada
    D->>P: "Venda nº 73"
```

Toda venda leva uma chave criada no aparelho. Na segunda vez, o banco encontra a chave e devolve a venda que já tinha gravado, e o estoque baixa uma vez só. Se ela mudou alguma coisa antes de tentar de novo, ele recusa e diz o número da primeira. Com as trocas é igual.

## Detalhes que deram trabalho

### Dividir R$ 10 entre três peças iguais

Os relatórios mostram o desconto peça por peça. Três vezes 3,33 dá 9,99, e esse centavo que falta já faz um relatório discordar do Financeiro. Por isso a consulta arredonda cada parte para baixo e entrega os centavos que sobram para os maiores restos. É o mesmo método que alguns países usam para dividir cadeiras no parlamento.

### Código de barras para roupa que vem sem

Se a peça já tem código, o app aceita (EAN-8, UPC-A, EAN-13 ou GTIN-14) e confere o último dígito, o que pega erro de leitura. Se não tem, ele cria um EAN-13 começado com 2, a faixa reservada para uso dentro da loja. Cada cor e tamanho ganha o seu.

### Foto direto do iPhone

O iPhone salva foto em HEIC, e a maioria dos navegadores não abre. O app reconhece o arquivo pelos primeiros bytes, já que a extensão nem sempre está certa, e abre com uma biblioteca em WebAssembly que só é baixada quando alguém precisa. Ele também gira as fotos deitadas e salva dois tamanhos, um para a ficha e outro para a lista.

### Texto que o Excel rodaria como fórmula

Uma cliente cadastrada como `=1+1` viraria fórmula no arquivo exportado. Todo texto que começa com `=`, `+`, `-` ou `@` ganha um apóstrofo na frente, e a planilha mostra como texto.

### Editar uma peça enquanto alguém vende

A dona abre uma peça com 5 no estoque. Enquanto ela escreve a descrição, saem duas. Se o formulário salvasse "5" de volta, desfaria essas vendas. O app manda quantas havia quando ela abriu a tela, e o banco aplica só a diferença.

### Apagar uma cliente e manter as vendas

Pela LGPD, a cliente pode pedir para ser apagada. O sistema limpa nome, telefone, aniversário, Instagram e o que foi escrito sobre ela nas observações. As vendas ficam, sem nome, e as contas da loja continuam batendo. Ele nunca pede CPF.

### Um backup de que ninguém precisa lembrar

O app escreve um pequeno script do Google para a dona colar na conta dela. Por volta das 3 da manhã, ele busca todos os dados, salva no Drive dela e mantém as 90 cópias mais recentes. O script tem uma chave própria, e o banco guarda só o hash. Um dos testes restaura um backup num banco vazio e confere se tudo voltou igual.

## Como eu testo

O app tem um modo de demonstração, que eu também uso para testar. Ele roda as migrações reais num PostgreSQL embutido no Node, atrás de um Supabase de mentira que eu escrevi (login, API e fotos), com 72 vendas inventadas. Nada encosta no projeto de verdade, então posso quebrar à vontade.

- **216 testes automáticos** cobrem as regras e o banco, incluindo o que cada papel pode ler.
- **75 verificações no Chrome** abrem o app compilado como dona e como vendedora, em tamanho de computador e de celular. Elas também passam pelas situações abaixo.

| O que o script faz | O que tem que acontecer |
|---|---|
| Toca duas vezes em "Confirmar venda" | Uma venda só |
| Corta a resposta depois que a venda é gravada e tenta de novo | Uma venda, estoque baixa uma vez |
| Vende uma peça que acabou em outro aparelho | O app explica e não vende |
| Vende uma peça enquanto a ficha dela é editada | Salvar a ficha não desfaz a venda |
| Entra como vendedora e lê as respostas da API | Nenhum custo em nenhuma delas |
| Liga o backup automático com um Google Drive de mentira | O arquivo chega com os dados |
| Termina tudo | O estoque é igual à soma das movimentações |

## De programa de computador a app na web

A primeira versão era um programa de computador que funcionava sem internet, numa máquina só, para uma pessoa: a dona. No mesmo dia comecei a levar tudo para a web, e foi isso que permitiu ter vendedoras, dois papéis e versão para celular. Um script importa os dados do SQLite antigo.

| Data | O que mudou |
|---|---|
| 28/11/2026 | Programa de computador com Electron e SQLite: peças e estoque |
| 28 e 29/11 | Mudança para o Supabase: login, papéis, fotos na nuvem, instalável no celular |
| 29/11 | Vendas, trocas, financeiro, relatórios e clientes |
| 24/12 | Versões 2.20 a 2.26: revisão geral, demonstração, teste de telas, backup e segurança |

## Em números

<table>
  <tr><td><b>Código</b></td><td>Cerca de 30 mil linhas: 19,8 mil do app, 3,5 mil de SQL, 4,8 mil de testes e 1,7 mil de scripts</td></tr>
  <tr><td><b>Banco</b></td><td>20 tabelas, 24 regras de acesso, 58 funções, 13 migrações</td></tr>
  <tr><td><b>Testes</b></td><td>216 testes automáticos em 27 arquivos, mais 75 verificações no navegador</td></tr>
</table>

## Limites

- A loja ainda não usa. O sistema está em teste.
- Vender precisa de internet, porque o estoque fica no banco. Sem conexão, o app avisa e guarda a venda em andamento.
- O PostgreSQL embutido atende uma conexão por vez, então meus testes vendem a última peça duas vezes seguidas. A trava existe para duas vendas no mesmo instante, e esse caso eu ainda não testei.
- O backup leva todos os dados, mas não leva as fotos.
- Ele não emite nota fiscal nem conversa com a maquininha. A dona digita as taxas.

Programo com ajuda de IA e confiro o resultado com testes automáticos.

## Contato

Sou Gildo Neto, estudante de Ciência da Computação em João Pessoa, e procuro estágio em desenvolvimento. Fale comigo pelo [LinkedIn](https://www.linkedin.com/in/gildo-neto-7b9674351).

Meu app de finanças pessoais também está aqui: [finance-demo](https://github.com/gildonetto/finance-demo).
