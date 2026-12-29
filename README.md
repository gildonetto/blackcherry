<img src="art/hero-en.svg" width="100%" alt="Animated banner. A clothes rail moves past a barcode scanner: before it, each garment is a line drawing with its code and its stock in every size; after it, the same garment is in full color with a price tag. The text says: From rail to receipt. Stock, sales and finance for a fitness-wear shop.">

# Black Cherry Gestão

One legging in this shop comes in three colors and four sizes, so for the stock it is twelve different things, each with its own count and its own barcode. This system keeps track of all of them. Staff record sales on a computer or a phone, and the owner follows profit, slow stock and customers.

I used to work at Black Cherry Fitwear, a fitness-wear shop, and I built this for it.

[Leia em português](README.pt-BR.md) | [My portfolio](https://gildo.duochunk.com.br/en/)

> [!NOTE]
> This repository is a showcase. The source code is private because the system was made for a real shop. Everything here was recorded on the demo version, so every name, phone number and amount is invented. The app itself is in Portuguese.

<table>
  <tr><td><b>Status</b></td><td>Version 2.26, in testing before it reaches the shop</td></tr>
  <tr><td><b>My part</b></td><td>All of it, from the database to the screens</td></tr>
  <tr><td><b>Built with</b></td><td>React 19, TypeScript, Vite, Supabase (PostgreSQL, login and photo storage), Cloudflare Pages</td></tr>
  <tr><td><b>Tested with</b></td><td>Vitest, PGlite, Playwright</td></tr>
</table>

## Two people sell the last jacket

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="art/last-piece-en-still.webp">
  <img src="art/last-piece-en.webp" width="100%" alt="Two phones side by side. Marina is selling a jacket on Instagram and Bia is selling the same jacket at the counter. Bia confirms first and gets sale number 73. When Marina confirms, the app removes the jacket from her sale and says it is sold out.">
</picture>
</p>

There is one black windbreaker left in size GG, the largest one. Marina, the owner, is selling it to someone on Instagram. At the counter, Bia has a customer who wants the same one. Bia confirms first. When Marina confirms, the database refuses, and the app takes the jacket out of her sale and tells her why.

A sale is a single function inside PostgreSQL. It locks the rows of the pieces being sold, always in the same order, checks the stock and only then saves. If one piece fails, nothing from that sale is saved.

## Contents

1. [A sale, start to finish](#a-sale-start-to-finish)
2. [What's in it](#whats-in-it)
3. [Who sees what](#who-sees-what)
4. [How it's built](#how-its-built)
5. [When the internet drops mid-sale](#when-the-internet-drops-mid-sale)
6. [Details that took work](#details-that-took-work)
7. [How I test it](#how-i-test-it)
8. [From a desktop app to the web](#from-a-desktop-app-to-the-web)
9. [In numbers](#in-numbers)
10. [Limits](#limits)
11. [Contact](#contact)

## A sale, start to finish

<p>
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="art/sale-still.webp">
  <img src="art/sale.webp" width="100%" alt="Recording of a sale on a computer: a barcode adds a legging, a search adds a sports top, then come a discount, Pix as the payment and the customer. The sale is saved and the home screen shows the new total for the day.">
</picture>
</p>

The first piece goes in by barcode, the way a reader does it: type the code, press Enter. The second is found by typing part of its name. Then come a discount, the payment (Pix, Brazil's instant transfer) and the customer. Back on the home screen, the day's total already counts the sale.

Some of it doesn't show in the clip:

- The unfinished sale stays saved on the device, so closing the tab by accident doesn't lose it.
- The card fee is calculated by the database, by payment method and number of installments.
- Each sale keeps its own copy of the piece's name, price and cost. Changing a price today doesn't rewrite last month's profit.

## What's in it

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="screens/home.webp" alt="Owner's home screen"><br>
      <b>Home.</b> Today's sales by payment method and the month so far. What the stock would bring in sits apart, inside a dashed box, because it isn't money yet.
    </td>
    <td width="50%" valign="top">
      <img src="screens/catalog.webp" alt="Catalog of pieces"><br>
      <b>Pieces.</b> Search by name, code, color or size. There are filters for low stock, sold out and pieces that stopped selling.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="screens/finance.webp" alt="Finance screen"><br>
      <b>Finance.</b> Revenue, cost, card fees, expenses and profit for any period. The panel on the right explains why the profit doesn't match the cash: buying stock takes money out, but it only counts against profit when the piece sells.
    </td>
    <td valign="top">
      <img src="screens/stock-log.webp" alt="Stock history"><br>
      <b>Stock history.</b> Everything that came in or went out, with the reason and who did it. Nobody can edit this list, and that includes the owner.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="screens/customer.webp" alt="A customer's page"><br>
      <b>Customers.</b> What she bought, the sizes she usually takes and how much she spends per purchase. Another screen shows birthdays, who buys the most and who hasn't been back.
    </td>
    <td valign="top">
      <img src="screens/reports.webp" alt="Reports screen"><br>
      <b>Reports.</b> Sales, finance, stock and customers in Excel, CSV or PDF, plus a printed list for counting the stock by hand.
    </td>
  </tr>
</table>

Exchanges are there too. The customer brings a piece back, takes another, and the app works out who owes the difference, using what she really paid after the discount.

## Who sees what

<img src="screens/roles-en.webp" width="100%" alt="The same legging on two phones. The owner sees price, cost, profit per piece, margin and the value of the stock at cost. The salesperson sees the price and the stock.">

This is the same legging on both phones.

| | Owner | Salesperson |
|---|---|---|
| Pieces, prices and stock | Yes | Yes |
| Cost, profit and margin | Yes | Never sent to her device |
| Sales | All of them | Her own, from the last 30 days |
| Customer's WhatsApp | Full number | `(11) 9••••-4321` |
| Finding a customer | The whole list | Needs 3 letters, shows up to 8 names |
| Exchanges | Any sale | Sales from the last 30 days |
| Refunds, canceling a sale, changing a price | Yes | No |
| Finance, reports and settings | Yes | No |

Hiding the cost on the screen would still send it to the browser, where anyone can open the developer tools and read it. PostgreSQL's row-level security decides which rows a person can read, and the cost was a column. So I moved it to tables of its own, which only the owner's login can open.

## How it's built

```mermaid
flowchart TB
    subgraph device["Computer or phone"]
        app["React app, installable (PWA)<br/>opens as owner or salesperson"]
        photos["Photo preparation<br/>rotate, resize, decode HEIC"]
        app --> photos
    end
    subgraph supabase["Supabase"]
        rules["PostgreSQL functions<br/>sell, exchange, count, report"]
        tables[("20 tables with<br/>row-level security")]
        storage[("Photo storage")]
        rules --> tables
    end
    drive["Owner's Google Drive"]

    app -->|"every stock change"| rules
    app -->|"reads what the role allows"| tables
    photos --> storage
    rules -->|"one backup every night"| drive
```

The screens are in React and the rules are in the database. Selling, exchanging and counting stock are PostgreSQL functions, and no login can write to the stock directly, so a mistake on a screen can't skip the checks.

Money is stored in whole cents. A return made at 10:30 p.m. counts on that same day, because dates follow São Paulo time and not the server's.

## When the internet drops mid-sale

The worst moment to lose the connection is right after the database saves the sale and right before the phone hears about it. The salesperson sees an error and taps the button again.

```mermaid
sequenceDiagram
    participant P as Salesperson's phone
    participant D as Database
    P->>D: Sale with request id 7f3a
    Note over D: Locks the pieces, checks the stock,<br/>saves the sale and the id
    D--xP: "Sale no. 73" gets lost
    Note over P: Shows the error.<br/>The sale is still on the phone
    P->>D: Same sale, same id 7f3a
    Note over D: This id was already used
    D->>P: "Sale no. 73"
```

Every sale carries an id created on the device. The second time, the database finds the id and returns the sale it had already saved, so the stock goes down once. If she changed something before trying again, it refuses and tells her the number the first one got. Exchanges work the same way.

## Details that took work

### Splitting R$ 10 across three equal pieces

The reports show the discount piece by piece. Three times 3.33 is 9.99, and that missing cent is enough for a report to disagree with the finance screen. So the query rounds every share down and hands the leftover cents to the largest remainders. It's the same method some countries use to divide seats in parliament.

### Barcodes for clothes that come without one

If a piece already has a barcode, the app accepts it (EAN-8, UPC-A, EAN-13 or GTIN-14) and checks the last digit, which catches a misread. If it doesn't, the app creates an EAN-13 starting with 2, the range reserved for codes used inside a shop. Each color and size gets its own.

### Photos straight from an iPhone

iPhones save photos as HEIC, and most browsers can't open that. The app recognizes the file by its first bytes, since the extension isn't always right, and decodes it with a WebAssembly library that is only downloaded when someone needs it. It also fixes sideways photos and saves two sizes, one for the page and one for the list.

### Text that Excel would run as a formula

A customer registered as `=1+1` would turn into a formula in the exported file. Any text starting with `=`, `+`, `-` or `@` gets an apostrophe in front, so the spreadsheet shows it as text.

### Editing a piece while someone sells it

The owner opens a piece with 5 in stock. While she types the description, two are sold. If the form saved "5" back, it would undo those sales. The app sends how many there were when she opened the page, and the database only applies the difference.

### Deleting a customer and keeping the sales

Under Brazil's data protection law, a customer can ask to be erased. The system wipes her name, phone, birthday, Instagram and whatever was typed about her in notes. The sales stay without a name, so the shop's numbers still add up. It never asks for a CPF, the Brazilian taxpayer number.

### A backup nobody has to remember

The app writes a small Google Apps Script for the owner to paste into her own account. Around 3 a.m. it fetches all the data, saves it to her Drive and keeps the last 90 copies. The script has its own key, and the database stores only the hash. One of the tests restores a backup into an empty database and checks that everything came back the same.

## How I test it

The app has a demo mode, and I use it for testing too. It runs the real migrations on a PostgreSQL embedded in Node, behind a small fake Supabase I wrote (login, API and photos), with 72 invented sales. Nothing touches the real project, so I can break things.

- **216 automated tests** cover the rules and the database, including what each role can read.
- **75 checks in Chrome** open the compiled app as owner and as salesperson, at computer and phone size. They also go through the situations below.

| What the script does | What has to happen |
|---|---|
| Taps "Confirm sale" twice | One sale |
| Cuts the answer after the sale is saved, then tries again | One sale, stock goes down once |
| Sells a piece that ran out on another device | It explains and doesn't sell |
| Sells a piece while its page is being edited | Saving the page doesn't undo the sale |
| Logs in as a salesperson and reads the API responses | No cost in any of them |
| Turns on the automatic backup with a fake Google Drive | The file arrives with the data |
| Finishes everything | The stock equals the sum of every movement |

## From a desktop app to the web

The first version was a desktop app that worked offline, on one computer, for one person: the owner. That same day I began moving it to the web, and that's what made it possible to have salespeople, two roles and a phone version. A script imports the data from the old SQLite file.

| Date | What changed |
|---|---|
| Nov 28, 2026 | Desktop app with Electron and SQLite: pieces and stock |
| Nov 28 and 29 | Move to Supabase: login, roles, photos in the cloud, installable on the phone |
| Nov 29 | Sales, exchanges, finance, reports and customers |
| Dec 24 | Versions 2.20 to 2.26: a full review, demo mode, screen tests, backup and security |

## In numbers

<table>
  <tr><td><b>Code</b></td><td>About 30,000 lines: 19,800 for the app, 3,500 of SQL, 4,800 of tests and 1,700 of scripts</td></tr>
  <tr><td><b>Database</b></td><td>20 tables, 24 access policies, 58 functions, 13 migrations</td></tr>
  <tr><td><b>Tests</b></td><td>216 automated tests in 27 files, plus 75 checks in the browser</td></tr>
</table>

## Limits

- The shop doesn't use it yet. It's still in testing.
- Selling needs the internet, because the stock lives in the database. Without a connection the app says so and keeps the unfinished sale.
- The embedded PostgreSQL handles one connection at a time, so my tests sell the last piece twice in a row. The row lock is there for two sales at the same instant, and I haven't tested that case yet.
- The backup has all the data, but not the photos.
- It doesn't issue tax invoices or talk to the card machine. The owner types in the card fees.

I program with the help of AI and check the result with automated tests.

## Contact

I'm Gildo Neto, a Computer Science student in João Pessoa, Brazil, looking for a software development internship. You can reach me on [LinkedIn](https://www.linkedin.com/in/gildo-neto-7b9674351).

My personal finance app is here too: [finance-demo](https://github.com/gildonetto/finance-demo).
