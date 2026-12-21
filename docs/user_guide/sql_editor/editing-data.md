---
title: Editing Query Results
summary: "Edit the results of your queries directly from the result table in the query tab"
icon: material/table-edit
---

Click the `Edit Data` button in the bottom right corner to enter edit mode.

![Image showing the edit data button in the result table](../../assets/images/edit-data-button.png)

Upon entering edit mode, extra information is fetched for the columns in your query, including data types and primary key information.

![Image showing off the result table in edit mode](../../assets/images/edit-data-main.png)

You can edit across multiple joins with tables and columns that are aliased, as long as all primary keys are in the result set, we should be able to generate the update script

![Image showing off result editing](../../assets/images/edit-data-editing.png)

## How it works
When you click `Edit Data` Beekeeper analyzes your query to determine the output columns and the tables used in the Select statement. It then maps those output columns back to the source columns from your tables to gather information like the data type, what primary keys are on the table, etc. This information allows us to determine whether or not we will be able to write an update query for that column

## Which columns can be edited

Edit mode marks the columns Beekeeper cannot write back to in the column header:

- **Primary key** columns show a key icon and are not editable.
- **Generated** columns show a lightning bolt icon and are not editable.
- Other **read-only** columns show a crossed-out edit icon. Hover the header to see the reason:
  - `Could not map field to an existing table column` — the output column is a derived expression or alias that does not match a real column.
  - `Could not find a table to link this column to within the query` — the column belongs to a table Beekeeper could not resolve.
  - `Could not find all primary keys for this column's linked table` — the table has no primary key, or not every primary key column is in the result set.

## Editing boolean columns

When a column's data type is boolean, clicking its cell opens a dropdown with the database's `false` and `true` values instead of a text input. If the column is nullable, the dropdown also offers `(NULL)`.
