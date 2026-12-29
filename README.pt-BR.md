<img src="art/hero-pt.svg" width="100%" alt="Banner animado. Uma arara de roupas passa por um leitor de código de barras: antes dele, cada peça é um desenho em linhas com o código e o estoque de cada tamanho; depois, a mesma peça aparece em cores, com etiqueta de preço. O texto diz: Do cabide ao caixa. Estoque, vendas e financeiro de uma loja de moda fitness.">

# Black Cherry Gestão

Uma legging desta loja vem em três cores e quatro tamanhos. Para o estoque, são doze coisas diferentes, cada uma com a sua contagem e o seu código de barras. Este sistema cuida de todas elas. A equipe registra a venda no computador ou no celular, e a dona acompanha o lucro, as peças paradas e os clientes.

Trabalhei na Black Cherry Fitwear, uma loja de roupa fitness, e fiz este sistema para ela.

[Read in English](README.md) | [Meu portfólio](https://gildo.duochunk.com.br/)

> [!NOTE]
> Todos os nomes, telefones e valores que aparecem aqui são inventados. As imagens são da demonstração, que você pode [rodar no seu computador](#rode-no-seu-computador).

<table>
  <tr><td><b>Situação</b></td><td>Pronto, versão 2.26</td></tr>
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

```sql
-- Trava as variações em ordem fixa: duas vendas ao mesmo tempo não se travam.
perform 1 from public.product_variants
  where id in (select (x ->> 'variant_id')::uuid from jsonb_array_elements(items) x)
  order by id
    for update;
```

Essa é a trava, tirada de [`insert_sale`](supabase/migrations/20261129000004_vendas_trocas.sql#L165). A ordem fixa evita um deadlock, em que duas vendas com as mesmas peças ficariam uma esperando a outra.

## Conteúdo

1. [Rode no seu computador](#rode-no-seu-computador)
2. [Uma venda do começo ao fim](#uma-venda-do-começo-ao-fim)
3. [O que tem nele](#o-que-tem-nele)
4. [Quem vê o quê](#quem-vê-o-quê)
5. [Como é feito](#como-é-feito)
6. [Quando a internet cai no meio da venda](#quando-a-internet-cai-no-meio-da-venda)
7. [Detalhes que deram trabalho](#detalhes-que-deram-trabalho)
8. [Como eu testo](#como-eu-testo)
9. [De programa de computador a app na web](#de-programa-de-computador-a-app-na-web)
10. [Em números](#em-números)
11. [Limites](#limites)
12. [Contato](#contato)

## Rode no seu computador

Você precisa do [Node](https://nodejs.org) 24 ou mais novo. Não tem conta para criar nem nada para configurar.

```bash
git clone https://github.com/gildonetto/blackcherry.git
cd blackcherry
npm ci
npm run demo
```

Abra <http://localhost:5180> e entre com um destes logins. A senha é `demo1234` nos dois.

|           | E-mail               |
| --------- | -------------------- |
| Dona      | `dona@demo.com`      |
| Vendedora | `vendedora@demo.com` |

A loja inteira roda na memória, com 72 vendas inventadas, e some quando você fecha. Para repetir a cena da jaqueta, entre como dona, abra "Movimentações" e use "Contagem" para deixar uma peça em 1. Depois entre como vendedora numa janela anônima e venda essa peça nas duas.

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
      <b>Início.</b> As vendas de hoje por forma de pagamento e o mês até agora. O que o estoque renderia fica à parte, num quadro tracejado, porque ainda não é dinheiro. <a href="src/renderer/src/pages/Home.tsx">Home.tsx</a>
    </td>
    <td width="50%" valign="top">
      <img src="screens/catalog.webp" alt="Catálogo de peças"><br>
      <b>Peças.</b> Busca por nome, código, cor ou tamanho. Tem filtro para estoque baixo, esgotadas e peças que pararam de vender. <a href="src/renderer/src/pages/Products.tsx">Products.tsx</a>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="screens/finance.webp" alt="Tela do Financeiro"><br>
      <b>Financeiro.</b> Faturamento, custo, taxas, despesas e lucro de qualquer período. O quadro da direita explica por que o lucro não bate com o caixa: comprar mercadoria tira dinheiro, mas só pesa no lucro quando a peça é vendida. <a href="src/renderer/src/pages/Finance.tsx">Finance.tsx</a>
    </td>
    <td valign="top">
      <img src="screens/stock-log.webp" alt="Movimentações do estoque"><br>
      <b>Movimentações.</b> Tudo que entrou e saiu, com o motivo e quem fez. Ninguém consegue editar essa lista, nem a dona. <a href="src/renderer/src/pages/Movements.tsx">Movements.tsx</a>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="screens/customer.webp" alt="Ficha de uma cliente"><br>
      <b>Clientes.</b> O que ela comprou, os tamanhos que mais leva e quanto gasta por compra. Outra tela mostra aniversários, quem compra mais e quem sumiu. <a href="src/renderer/src/pages/CustomerDetail.tsx">CustomerDetail.tsx</a>
    </td>
    <td valign="top">
      <img src="screens/reports.webp" alt="Tela de relatórios"><br>
      <b>Relatórios.</b> Vendas, financeiro, estoque e clientes em Excel, CSV ou PDF, mais uma lista impressa para contar o estoque à mão. <a href="src/renderer/src/pages/Reports.tsx">Reports.tsx</a>
    </td>
  </tr>
</table>

Troca também entra. A cliente devolve uma peça, leva outra, e o app calcula quem paga a diferença, usando o que ela pagou de verdade depois do desconto.

## Quem vê o quê

<img src="screens/roles-pt.webp" width="100%" alt="A mesma legging em dois celulares. A dona vê preço, custo, lucro por peça, margem e o valor do estoque pelo custo. A vendedora vê o preço e o estoque.">

É a mesma legging nos dois celulares.

|                                                | Dona              | Vendedora                                |
| ---------------------------------------------- | ----------------- | ---------------------------------------- |
| Peças, preços e estoque                        | Sim               | Sim                                      |
| Custo, lucro e margem                          | Sim               | Nem chega ao aparelho dela               |
| Vendas                                         | Todas             | As dela, dos últimos 30 dias             |
| WhatsApp da cliente                            | Número inteiro    | `(11) 9••••-4321`                        |
| Procurar cliente                               | A lista toda      | Precisa de 3 letras e mostra até 8 nomes |
| Trocas                                         | De qualquer venda | De vendas dos últimos 30 dias            |
| Devolver dinheiro, cancelar venda, mudar preço | Sim               | Não                                      |
| Financeiro, relatórios e configurações         | Sim               | Não                                      |

Esconder o custo na tela ainda mandaria o número para o navegador, e qualquer pessoa abre as ferramentas de desenvolvedor e lê. A segurança por linha do PostgreSQL decide quais linhas cada pessoa pode ler, e o custo era uma coluna. Por isso ele foi para tabelas próprias, que só o login da dona abre.

```sql
create policy "equipe lê variações" on public.product_variants for select to authenticated using (public.is_staff());
create policy "dona lê custos" on public.variant_costs for select to authenticated using (public.is_owner());
```

A primeira linha deixa a equipe toda ler peças e preços. A segunda abre os custos só para a dona. As outras regras de acesso estão [no mesmo arquivo](supabase/migrations/20261128000001_esquema_inicial.sql#L782).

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

| Pasta                                                             | O que tem                                                                                |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [`supabase/migrations`](supabase/migrations)                      | O banco: tabelas, regras de acesso e as funções que vendem, trocam e fazem os relatórios |
| [`src/shared`](src/shared)                                        | Regras que não precisam de tela: dinheiro, código de barras, exportação, validação       |
| [`src/renderer/src`](src/renderer/src)                            | O app em React: páginas, componentes, fotos e a venda em andamento                       |
| [`supabase/functions`](supabase/functions/criar-usuaria/index.ts) | A única Edge Function do Supabase. Ela cria o login de uma vendedora                     |
| [`scripts`](scripts)                                              | A demonstração, os testes de tela e os scripts que importam e restauram dados            |
| [`tests`](tests)                                                  | As regras e as migrações reais, testadas num PostgreSQL embutido                         |

Os dados e as chaves da loja não estão no repositório. As [notas técnicas](docs/notas-tecnicas.md) listam todos os comandos e as regras do negócio.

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

```sql
-- Com duas iguais ao mesmo tempo, a segunda espera a primeira terminar aqui.
insert into private.requests (id, user_id, kind, payload_hash)
values (p_id, auth.uid(), p_kind, hash)
on conflict (id) do nothing;
```

Se os dois pedidos chegam no mesmo instante, o segundo espera nessa linha até o primeiro terminar. Ela faz parte de [`begin_request`](supabase/migrations/20261224000001_correcoes.sql#L29).

## Detalhes que deram trabalho

### Dividir R$ 10 entre três peças iguais

Os relatórios mostram o desconto peça por peça. Três vezes 3,33 dá 9,99, e esse centavo que falta já faz um relatório discordar do Financeiro. Por isso [a consulta](supabase/migrations/20261130000004_relatorios.sql#L59) arredonda cada parte para baixo e entrega os centavos que sobram para os maiores restos. É o mesmo método que alguns países usam para dividir cadeiras no parlamento.

### Código de barras para roupa que vem sem

Se a peça já tem código, o app aceita (EAN-8, UPC-A, EAN-13 ou GTIN-14) e [confere o último dígito](src/shared/barcode.ts#L10), o que pega erro de leitura. Se não tem, ele [cria um EAN-13](src/shared/barcode.ts#L26) começado com 2, a faixa reservada para uso dentro da loja. Cada cor e tamanho ganha o seu.

### Foto direto do iPhone

O iPhone salva foto em HEIC, e a maioria dos navegadores não abre. O app [reconhece o arquivo pelos primeiros bytes](src/shared/photoRules.ts#L30), já que a extensão nem sempre está certa, e abre com uma biblioteca em WebAssembly que [só é baixada quando alguém precisa](src/renderer/src/lib/photos/prepare.ts#L18). Ele também gira as fotos deitadas e salva dois tamanhos, um para a ficha e outro para a lista.

### Texto que o Excel rodaria como fórmula

Uma cliente cadastrada como `=1+1` viraria fórmula no arquivo exportado. Todo texto que começa com `=`, `+`, `-` ou `@` ganha um apóstrofo na frente, e a planilha mostra como texto. Esta é [a função inteira](src/shared/export.ts#L43):

```ts
export function safeText(text: string): string {
  return /^[=+\-@\t\r\n]/.test(text) ? `'${text}` : text
}
```

### Editar uma peça enquanto alguém vende

A dona abre uma peça com 5 no estoque. Enquanto ela escreve a descrição, saem duas. Se o formulário salvasse "5" de volta, desfaria essas vendas. O app manda quantas havia quando ela abriu a tela, e [o banco aplica só a diferença](supabase/migrations/20261224000001_correcoes.sql#L239).

### Apagar uma cliente e manter as vendas

Pela LGPD, a cliente pode pedir para ser apagada. O sistema [limpa nome](supabase/migrations/20261224000001_correcoes.sql#L324), telefone, aniversário, Instagram e o que foi escrito sobre ela nas observações. As vendas ficam, sem nome, e as contas da loja continuam batendo. Ele nunca pede CPF.

### Um backup de que ninguém precisa lembrar

O app [escreve um pequeno script do Google](src/shared/driveScript.ts#L13) para a dona colar na conta dela. Por volta das 3 da manhã, ele busca todos os dados, salva no Drive dela e mantém as 90 cópias mais recentes. O script tem uma chave própria, e o banco guarda só o hash. [Um dos testes](tests/pg/backup.test.ts) restaura um backup num banco vazio e confere se tudo voltou igual.

## Como eu testo

O app tem um modo de demonstração, que eu também uso para testar. Ele roda as migrações reais num PostgreSQL embutido no Node, atrás de [um Supabase de mentira](scripts/demo/supabase.mjs) que eu escrevi (login, API e fotos), com 72 vendas inventadas. Nada encosta no projeto de verdade, então posso quebrar à vontade.

- **216 testes automáticos** cobrem as regras e o banco, incluindo o que cada papel pode ler.
- **75 verificações no Chrome** abrem o app compilado como dona e como vendedora, em tamanho de computador e de celular. Elas também passam pelas situações abaixo.

| O que o script faz                                            | O que tem que acontecer                    |
| ------------------------------------------------------------- | ------------------------------------------ |
| Toca duas vezes em "Confirmar venda"                          | Uma venda só                               |
| Corta a resposta depois que a venda é gravada e tenta de novo | Uma venda, estoque baixa uma vez           |
| Vende uma peça que acabou em outro aparelho                   | O app explica e não vende                  |
| Vende uma peça enquanto a ficha dela é editada                | Salvar a ficha não desfaz a venda          |
| Entra como vendedora e lê as respostas da API                 | Nenhum custo em nenhuma delas              |
| Liga o backup automático com um Google Drive de mentira       | O arquivo chega com os dados               |
| Termina tudo                                                  | O estoque é igual à soma das movimentações |

```bash
npm test             # regras e banco
npm run test:telas   # o app no Chrome, que precisa estar instalado
```

## De programa de computador a app na web

A primeira versão era um programa de computador que funcionava sem internet, numa máquina só, para uma pessoa: a dona. No mesmo dia comecei a levar tudo para a web, e foi isso que permitiu ter vendedoras, dois papéis e versão para celular. [Um script](scripts/importar-sqlite.mjs) importa os dados do SQLite antigo.

| Data       | O que mudou                                                                          |
| ---------- | ------------------------------------------------------------------------------------ |
| 28/11/2026 | Programa de computador com Electron e SQLite: peças e estoque                        |
| 28 e 29/11 | Mudança para o Supabase: login, papéis, fotos na nuvem, instalável no celular        |
| 29/11      | Vendas, trocas, financeiro, relatórios e clientes                                    |
| 24/12      | Versões 2.20 a 2.26: revisão geral, demonstração, teste de telas, backup e segurança |

Trabalhei numa cópia privada, então o código aqui já começa na versão pronta.

## Em números

<table>
  <tr><td><b>Código</b></td><td>Cerca de 30 mil linhas: 19,9 mil do app, 3,5 mil de SQL, 4,8 mil de testes e 1,7 mil de scripts</td></tr>
  <tr><td><b>Banco</b></td><td>20 tabelas, 24 regras de acesso, 62 funções, 13 migrações</td></tr>
  <tr><td><b>Testes</b></td><td>216 testes automáticos em 27 arquivos, mais 75 verificações no navegador</td></tr>
</table>

## Limites

- Vender precisa de internet, porque o estoque fica no banco. Sem conexão, o app avisa e guarda a venda em andamento.
- O PostgreSQL embutido atende uma conexão por vez, então meus testes vendem a última peça duas vezes seguidas. A trava existe para duas vendas no mesmo instante, e esse caso eu ainda não testei.
- O backup leva todos os dados, mas não leva as fotos.
- Ele não emite nota fiscal nem conversa com a maquininha. A dona digita as taxas.

Programo com ajuda de IA e confiro o resultado com testes automáticos.

## Contato

Sou Gildo Neto, estudante de Ciência da Computação em João Pessoa, e procuro estágio em desenvolvimento. Fale comigo pelo [LinkedIn](https://www.linkedin.com/in/gildo-neto-7b9674351).

Meu app de finanças pessoais também está aqui: [finance](https://github.com/gildonetto/finance).
