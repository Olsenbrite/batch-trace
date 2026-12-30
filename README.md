# batch-trace

A food factory learns that a supplier lot is bad. Which finished batches used it, where did they go, and what is still in the warehouse? This small web app answers that, and the reverse: a pack came back, so what went into it?

The company (Tamarro Sauce Works), its suppliers, customers, phone numbers and weights are all invented. A script generates them.

![The recall screen for lot L-109: a label with the lot details, the kilograms shipped and in stock, the chain of batches, and the customers to call](docs/recall.png)

## What it does

- **Traces in both directions**, through any number of steps. A lot can go into a mix, the mix into a sauce, and leftover sauce back into a later mix.
- **Shows the answer first**: kilograms shipped, kilograms to block in the warehouse, and the customers to call. The same list downloads as a CSV file.
- **Records a new batch**, and refuses it if it uses more than is left, an expired lot, a lot that had not arrived yet, an unknown code, the batch itself, or a made-on date in the future.

## Run it

You need Node 24.

```
npm ci
npm start
```

Open http://localhost:3000 and try `L-109` or `B-307`. The data is kept in the `data` folder. Delete that folder to start again with fresh dates.

Or with Docker:

```
docker build -t batch-trace .
docker run --rm -p 127.0.0.1:3000:3000 batch-trace
```

Add `-v batch-trace:/app/data` to the second command to keep the data after the container stops.

## Tests

`npm test` runs everything. The browser tests need Google Chrome.

| Tests | What they check |
|---|---|
| 11 on tracing (`node:test`) | Both directions, rework, a loop in damaged data, mass balance, and a safe CSV file |
| 16 on the API (`node:test`) | Every reason to refuse a batch, that a refused batch leaves nothing behind, and two connections that want the same stock |
| 4 in the browser (Playwright) | Recall a lot and compare the CSV with the screen; trace a returned pack at phone width; record a batch that is first refused, then corrected, and see that the old answer is gone; draw a chain with a loop in it |

Mass balance here means: for every lot and batch, stock is received or made, minus used, minus shipped, and never below zero. The test adds these up again from the raw tables. It checks the calculation. It cannot find food that nobody recorded.

## Choices

- **One recursive SQL query per direction.** Nobody knows in advance how many steps a chain has, so a fixed number of joins would miss batches.
- **Weights are whole grams.** Sums of decimals such as 0.1 + 0.2 are not exact on a computer, and a stock check must be.
- **Stock is calculated, never stored.** What is left always comes from the records, so the two cannot disagree.
- **The stock check and the save are one transaction.** If the third ingredient is refused, the first two are not taken either.
- **The whole batch is recalled**, even if only a little of the bad lot went in. Nobody can say which jar it is in.
- **No packages at run time.** The server uses the HTTP server and SQLite that come with Node. React and Vite are only needed to build the page.

## Limits

- There is no login and no record of who changed what. It listens only on your own computer unless you set `HOST`. Inside Docker `HOST` is open, so keep `127.0.0.1` in the `docker run` command.
- Suppliers, lots and shipments come from the script. Only batches have a form.
- Weight made is not compared with weight used, because water and cooking change it.
- A saved batch cannot be corrected or deleted in the app.
- Only Chrome is covered by the tests.
