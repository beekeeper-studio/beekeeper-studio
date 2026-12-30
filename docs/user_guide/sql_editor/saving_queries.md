---
title: Saved Queries
summary: "Save your SQL queries to use them later"
icon: material/content-save
---

Sometimes we have queries that we use repetitively. To avoid losing our SQL queries, we can save them to a file, or use the Saved Queries panel.

## Save a query

You can save a query by pressing `Ctrl+S` or clicking the `Save` button at the bottom right of the Query Editor.

![Saving a query in Query Editor](../../assets/images/saving-queries-1.gif)

After that, you can type the name of the query (you can rename it later), and then click `Save`.

## Open the saved queries

You can open the Saved Queries panel by clicking the Saved Queries icon at the sidebar. After that, open the query with double click.

![Opening Saved Queries](../../assets/images/saving-queries-2.gif)

## Query edit history

Beekeeper Studio keeps a version history of every saved query. Right-click the query in the Saved Queries panel and choose **View Edit History**.

Versions are listed newest first, grouped by how long ago they were saved. Select one to see its text, and tick **Highlight changes** to diff it against the version saved before it. A version that only renamed the query says *Changed the title to "…"* instead of showing a diff.

**Restore this version** replaces the query with that version, which is recorded as a new entry, so restoring can be undone the same way. Unsaved edits in the open tab are listed as their own entry until you save.

In a cloud workspace each version also shows who saved it, and restoring needs write access to the query. History belongs to the saved query, and is deleted along with it.

## Import SQL files

To import query files, you can click the import button, and then click `Import .sql files`. Or click `File > Import SQL Files`. It accepts multiple files of `.sql` or any text file format. Be aware that this will make a copy of your file to your Saved Queries. Any changes from the original files will not be reflected in Beekeepe Studio.

![Clicking import from Saved Queries](../../assets/images/saving-queries-3.png)

![Clicking import from File menu](../../assets/images/saving-queries-4.png)

## Where does Beekeeper Studio save my SQL Queries?

When you save SQL queries in Beekeeper Studio they are persisted to a SQLite database in your local configuration directory. Please see [Data Storage Location](../../support/data-location.md) for more details.
