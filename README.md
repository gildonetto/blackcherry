# Black Cherry Gestão

Inventory and sales system for Black Cherry Fitwear, a fitness-wear shop where I used to work. Staff record sales on a computer or a phone, and the owner follows profit, slow-moving stock and customers.

[Versão em português](README.pt-BR.md) · [My portfolio](https://gildo.duochunk.com.br/en/)

![Owner's home screen, with today's sales, the month's result and the current stock](screens/home-owner.png)

> **This repository is a showcase.** The source code is private because the system was made for a real shop. Every name, phone number and amount in the screenshots is made up. The app itself is in Portuguese.

| | |
|---|---|
| **My part** | All of it, from the database to the screens |
| **Status** | In testing, before reaching the shop |
| **Built with** | React, TypeScript, Vite, Supabase (PostgreSQL) |
| **Tested with** | Vitest, PGlite, Playwright |

## What it does

- **Sales:** search by name, color, size or barcode, with exchanges and returns.
- **Stock:** each color and size is counted separately, and every change is recorded.
- **Finance:** revenue, cost, card fees, expenses and profit for any period.
- **Customers:** purchase history, birthdays and who hasn't bought in a while.
- **Reports:** export to Excel, CSV and PDF.
- **Backup:** manual download or a daily copy to Google Drive.

## Decisions worth explaining

### Only the owner sees the cost

Salespeople can't see cost or profit. Hiding those numbers on screen wasn't enough, because the data would still reach the browser. PostgreSQL's row-level security filters rows, not columns, so I moved cost to separate tables that only the owner can read.

This is the same home screen for a salesperson:

![Salesperson's home screen, without cost, profit or the finance menu](screens/home-salesperson.png)

### Two sales can't take the last item

Stock only changes through database functions. Each one locks the item's row before checking the quantity, so if two sales compete for the last piece, one goes through and the other gets an "out of stock" error.

### No cent goes missing

Money is stored as whole cents, never as decimals. When a sale has a discount, it is split across the items so that the total in the reports matches the finance screen.

### Old sales keep their numbers

Each sale stores its own copy of the product name, price and cost. Changing a price today doesn't change last month's profit.

### Deleting a customer keeps the sales

Deleting a customer erases their personal data but keeps the sales without a name, so the shop's results stay correct. The system never asks for a CPF, the Brazilian taxpayer number.

## More screens

| Products | Finance |
|---|---|
| ![Product catalog](screens/products.png) | ![Finance screen](screens/finance.png) |

| Home | New sale | Products |
|---|---|---|
| ![Home on a phone](screens/mobile-home.png) | ![New sale on a phone](screens/mobile-sale.png) | ![Products on a phone](screens/mobile-products.png) |

## How I test it

- The database tests run the real migrations on an embedded PostgreSQL, including the access rules.
- A script opens the app in Chrome, visits the screens as owner and as salesperson, on computer and phone sizes, and goes through the main flows.

I program with the help of AI and check the result with automated tests.

## Contact

I'm Gildo Neto, a Computer Science student in João Pessoa, Brazil, looking for a software development internship. You can reach me on [LinkedIn](https://www.linkedin.com/in/gildo-neto-7b9674351).
