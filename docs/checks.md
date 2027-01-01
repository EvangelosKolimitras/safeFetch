# Checks

A check says what an answer has to be, and `data` gets the type it proves. `@osofos/safefetch/check` has what most answers need, without a dependency:

```ts
import { array, boolean, literal, nullable, number, object, optional, record, string, union, type Infer } from "@osofos/safefetch/check";

const Card = object({ kind: literal("card"), last4: string });
const Transfer = object({ kind: literal("transfer"), iban: string });

const Order = object({
  id: number,
  status: literal("open", "paid", "sent"),
  isGift: boolean,
  items: array(object({ name: string, price: number })),
  paidWith: union(Card, Transfer),
  sentAt: nullable(string),      // text or null
  note: optional(string),        // the key may be missing
  labels: record(string),        // any keys, all with text
});
type Order = Infer<typeof Order>;

const order = await api.get("/orders/:id", { params: { id: 7 }, schema: Order });
```

They only check. Nothing is converted: a date stays the text it was sent as. Keys you don't name are left alone.

## Ids that can't be mixed up

`brand()` gives a value a type of its own. An order's id then can't be used where a user's is asked for:

```ts
import { brand, number, object, string } from "@osofos/safefetch/check";

const UserId = brand(number, "UserId");
const Person = object({ id: UserId, name: string });
```

`is()` checks a value from somewhere else, such as an id from the page's URL:

```ts
import { brand, is, string } from "@osofos/safefetch/check";

const FolderId = brand(string, "FolderId");
if (is(FolderId, text)) openFolder(text);
```

## Data that contains its own kind

TypeScript can't work out such a type, so say it, and use `lazy()`:

```ts
import { array, lazy, object, string, type Check } from "@osofos/safefetch/check";

interface Folder { readonly name: string; readonly folders: readonly Folder[] }
const Folder: Check<Folder> = object({ name: string, folders: array(lazy(() => Folder)) });
```

## Your own, and other libraries'

A type predicate works too, and so does any [Standard Schema](https://standardschema.dev):

```ts
const isTags = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((tag) => typeof tag === "string");

const tags = await safeFetch("/api/tags", { schema: isTags });
```

A predicate you write can claim more than it checks. The built-in checks can't.
