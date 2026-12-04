-- Sample data for trying Beekeeper Studio's Sybase ASE client.
-- Database `sakila_ase`, owned by login beekeeper / example1 (sa / sybase also works).
-- The entrypoint runs it on first boot (marker /data/.sample-loaded).
use master
go
if not exists (select 1 from master..sysdevices where name = 'devdata')
  disk init name = 'devdata', physname = '/data/devdata.dat', size = '200M'
go
if db_id('sakila_ase') is null
  create database sakila_ase on devdata = '150M'
go
if not exists (select 1 from master..syslogins where name = 'beekeeper')
  exec sp_addlogin 'beekeeper', 'example1', 'sakila_ase'
go
use sakila_ase
go
if (select suser_name(suid) from master..sysdatabases where name = 'sakila_ase') != 'beekeeper'
  exec sp_changedbowner 'beekeeper', 'true'
go
use master
go
exec sp_dboption 'sakila_ase', 'select into/bulkcopy/pllsort', true
go
exec sp_dboption 'sakila_ase', 'trunc log on chkpt', true
go
use sakila_ase
go
checkpoint
go
if object_id('customers') is null
begin
  create table customers (
    id int identity primary key,
    first_name varchar(40) not null,
    last_name varchar(40) not null,
    email varchar(100) null,
    city varchar(40) null,
    vip bit default 0 not null,
    balance money default 0 not null,
    created_at datetime default getdate() not null,
    notes text null
  )
  create unique index customers_email on customers (email)
end
go
if object_id('products') is null
  create table products (
    sku char(8) not null primary key,
    name univarchar(60) not null,
    category varchar(20) not null,
    price numeric(10,2) not null,
    in_stock int default 0 not null,
    released date null,
    thumbnail varbinary(16) null
  )
go
if object_id('orders') is null
  create table orders (
    id int identity primary key,
    customer_id int not null references customers(id),
    placed_at datetime not null,
    status varchar(12) default 'new' not null,
    total numeric(12,2) default 0 not null
  )
go
if object_id('order_items') is null
  create table order_items (
    order_id int not null references orders(id),
    line_no smallint not null,
    sku char(8) not null references products(sku),
    quantity int not null,
    unit_price numeric(10,2) not null,
    primary key (order_id, line_no)
  )
go
if object_id('big_numbers') is null
  create table big_numbers (
    id bigint not null primary key,
    label varchar(30) null,
    ratio float null
  )
go
if not exists (select 1 from customers)
begin
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Ada', 'Lovelace', 'ada.lovelace@example.com', 'London', 1, 161.92, dateadd(dd, -0, '2026-11-30 09:30'), 'Prefers email contact.')
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Grace', 'Hopper', 'grace.hopper@example.com', 'New York', 0, 75.42, dateadd(dd, -13, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Alan', 'Turing', 'alan.turing@example.com', 'Paris', 0, 325.47, dateadd(dd, -26, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Linus', 'Torvalds', 'linus.torvalds@example.com', 'Berlin', 0, 36.22, dateadd(dd, -39, '2026-11-30 09:30'), 'Prefers email contact.')
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Margaret', 'Hamilton', 'margaret.hamilton@example.com', 'Tokyo', 0, 267.94, dateadd(dd, -52, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Dennis', 'Ritchie', 'dennis.ritchie@example.com', 'Toronto', 1, 182.84, dateadd(dd, -65, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Barbara', 'Liskov', 'barbara.liskov@example.com', 'Sydney', 0, 29.0, dateadd(dd, -78, '2026-11-30 09:30'), 'Prefers email contact.')
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Ken', 'Thompson', 'ken.thompson@example.com', 'Austin', 0, 253.72, dateadd(dd, -91, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Frances', 'Allen', 'frances.allen@example.com', 'Dublin', 0, 18.75, dateadd(dd, -104, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Edsger', 'Dijkstra', 'edsger.dijkstra@example.com', 'Oslo', 0, 216.82, dateadd(dd, -117, '2026-11-30 09:30'), 'Prefers email contact.')
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Radia', 'Perlman', 'radia.perlman@example.com', 'London', 1, 34.93, dateadd(dd, -130, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Donald', 'Knuth', 'donald.knuth@example.com', 'New York', 0, 45.36, dateadd(dd, -143, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Katherine', 'Johnson', 'katherine.johnson@example.com', 'Paris', 0, 212.26, dateadd(dd, -156, '2026-11-30 09:30'), 'Prefers email contact.')
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Tim', 'Berners-Lee', 'tim.bernerslee@example.com', 'Berlin', 0, 413.43, dateadd(dd, -169, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Hedy', 'Lamarr', 'hedy.lamarr@example.com', 'Tokyo', 0, 61.9, dateadd(dd, -182, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('John', 'Backus', 'john.backus@example.com', 'Toronto', 1, 111.62, dateadd(dd, -195, '2026-11-30 09:30'), 'Prefers email contact.')
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Sophie', 'Wilson', 'sophie.wilson@example.com', 'Sydney', 0, 313.72, dateadd(dd, -208, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Niklaus', 'Wirth', 'niklaus.wirth@example.com', 'Austin', 0, 473.85, dateadd(dd, -221, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Annie', 'Easley', 'annie.easley@example.com', 'Dublin', 0, 288.55, dateadd(dd, -234, '2026-11-30 09:30'), 'Prefers email contact.')
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Bjarne', 'Stroustrup', 'bjarne.stroustrup@example.com', 'Oslo', 0, 198.34, dateadd(dd, -247, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Jean', 'Sammet', 'jean.sammet@example.com', 'London', 1, 488.13, dateadd(dd, -260, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Guido', 'van Rossum', 'guido.vanrossum@example.com', 'New York', 0, 23.29, dateadd(dd, -273, '2026-11-30 09:30'), 'Prefers email contact.')
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Mary', 'Keller', 'mary.keller@example.com', 'Paris', 0, 429.23, dateadd(dd, -286, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('James', 'Gosling', 'james.gosling@example.com', 'Berlin', 0, 144.8, dateadd(dd, -299, '2026-11-30 09:30'), null)
  insert into customers (first_name, last_name, email, city, vip, balance, created_at, notes) values ('Lynn', 'Conway', 'lynn.conway@example.com', 'Tokyo', 0, 72.13, dateadd(dd, -312, '2026-11-30 09:30'), 'Prefers email contact.')
end
go
if not exists (select 1 from products)
begin
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0001', 'Widget', 'tools', 4.99, 60, '2020-01-15', 0x000b16212c37424d)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0002', 'Gadget', 'tools', 12.50, 292, '2021-02-15', 0x25303b46515c6772)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0003', 'Sprocket', 'parts', 0.75, 157, '2022-03-15', 0x4a55606b76818c97)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0004', 'Gizmo', 'gadgets', 29.99, 286, '2023-04-15', 0x6f7a85909ba6b1bc)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0005', 'Doohickey', 'gadgets', 7.25, 92, '2024-05-15', 0x949faab5c0cbd6e1)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0006', 'Thingamajig', 'gadgets', 15.00, 52, '2025-06-15', 0xb9c4cfdae5f0fb06)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0007', 'Bolt', 'parts', 0.10, 297, '2020-07-15', 0xdee9f4ff0a15202b)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0008', 'Nut', 'parts', 0.05, 292, '2021-08-15', 0x030e19242f3a4550)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0009', 'Hammer', 'tools', 18.40, 96, '2022-09-15', 0x28333e49545f6a75)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0010', 'Wrench', 'tools', 22.10, 190, '2023-01-15', 0x4d58636e79848f9a)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0011', 'Cafe Mug', 'kitchen', 9.95, 49, '2024-02-15', 0x727d88939ea9b4bf)
  insert into products (sku, name, category, price, in_stock, released, thumbnail) values ('SKU-0012', 'Teapot', 'kitchen', 24.00, 280, '2025-03-15', 0x97a2adb8c3ced9e4)
end
go
if not exists (select 1 from orders)
begin
  insert into orders (customer_id, placed_at, status) values (23, dateadd(hh, -17, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (16, dateadd(hh, -34, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (23, dateadd(hh, -51, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (17, dateadd(hh, -68, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (17, dateadd(hh, -85, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (2, dateadd(hh, -102, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (11, dateadd(hh, -119, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (9, dateadd(hh, -136, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (21, dateadd(hh, -153, '2026-12-01 12:00'), 'delivered')
  insert into orders (customer_id, placed_at, status) values (20, dateadd(hh, -170, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (16, dateadd(hh, -187, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (5, dateadd(hh, -204, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (3, dateadd(hh, -221, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (19, dateadd(hh, -238, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (20, dateadd(hh, -255, '2026-12-01 12:00'), 'delivered')
  insert into orders (customer_id, placed_at, status) values (13, dateadd(hh, -272, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (15, dateadd(hh, -289, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (2, dateadd(hh, -306, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (18, dateadd(hh, -323, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (5, dateadd(hh, -340, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (16, dateadd(hh, -357, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (16, dateadd(hh, -374, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (12, dateadd(hh, -391, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (21, dateadd(hh, -408, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (18, dateadd(hh, -425, '2026-12-01 12:00'), 'delivered')
  insert into orders (customer_id, placed_at, status) values (24, dateadd(hh, -442, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (1, dateadd(hh, -459, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (12, dateadd(hh, -476, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (11, dateadd(hh, -493, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (22, dateadd(hh, -510, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (15, dateadd(hh, -527, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (6, dateadd(hh, -544, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (15, dateadd(hh, -561, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (5, dateadd(hh, -578, '2026-12-01 12:00'), 'delivered')
  insert into orders (customer_id, placed_at, status) values (17, dateadd(hh, -595, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (9, dateadd(hh, -612, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (14, dateadd(hh, -629, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (15, dateadd(hh, -646, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (25, dateadd(hh, -663, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (5, dateadd(hh, -680, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (11, dateadd(hh, -697, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (17, dateadd(hh, -714, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (11, dateadd(hh, -731, '2026-12-01 12:00'), 'delivered')
  insert into orders (customer_id, placed_at, status) values (18, dateadd(hh, -748, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (7, dateadd(hh, -765, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (11, dateadd(hh, -782, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (4, dateadd(hh, -799, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (13, dateadd(hh, -816, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (17, dateadd(hh, -833, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (1, dateadd(hh, -850, '2026-12-01 12:00'), 'shipped')
  insert into orders (customer_id, placed_at, status) values (3, dateadd(hh, -867, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (2, dateadd(hh, -884, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (18, dateadd(hh, -901, '2026-12-01 12:00'), 'delivered')
  insert into orders (customer_id, placed_at, status) values (9, dateadd(hh, -918, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (20, dateadd(hh, -935, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (15, dateadd(hh, -952, '2026-12-01 12:00'), 'new')
  insert into orders (customer_id, placed_at, status) values (17, dateadd(hh, -969, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (6, dateadd(hh, -986, '2026-12-01 12:00'), 'paid')
  insert into orders (customer_id, placed_at, status) values (17, dateadd(hh, -1003, '2026-12-01 12:00'), 'cancelled')
  insert into orders (customer_id, placed_at, status) values (2, dateadd(hh, -1020, '2026-12-01 12:00'), 'new')
end
go
if not exists (select 1 from order_items)
begin
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (1, 1, 'SKU-0010', 4, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (2, 1, 'SKU-0006', 8, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (2, 2, 'SKU-0010', 8, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (2, 3, 'SKU-0006', 5, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (2, 4, 'SKU-0004', 3, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (3, 1, 'SKU-0010', 5, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (4, 1, 'SKU-0012', 8, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (4, 2, 'SKU-0005', 10, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (4, 3, 'SKU-0002', 2, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (5, 1, 'SKU-0006', 3, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (5, 2, 'SKU-0008', 7, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (6, 1, 'SKU-0009', 10, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (7, 1, 'SKU-0010', 8, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (7, 2, 'SKU-0010', 8, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (7, 3, 'SKU-0002', 2, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (8, 1, 'SKU-0001', 5, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (9, 1, 'SKU-0005', 7, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (9, 2, 'SKU-0011', 6, 9.95)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (9, 3, 'SKU-0001', 8, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (9, 4, 'SKU-0006', 3, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (10, 1, 'SKU-0001', 4, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (10, 2, 'SKU-0005', 3, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (10, 3, 'SKU-0012', 4, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (10, 4, 'SKU-0007', 7, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (11, 1, 'SKU-0008', 7, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (11, 2, 'SKU-0009', 5, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (12, 1, 'SKU-0012', 7, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (12, 2, 'SKU-0006', 7, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (12, 3, 'SKU-0004', 3, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (13, 1, 'SKU-0004', 4, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (13, 2, 'SKU-0001', 8, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (14, 1, 'SKU-0005', 1, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (14, 2, 'SKU-0003', 7, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (14, 3, 'SKU-0009', 6, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (15, 1, 'SKU-0003', 9, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (15, 2, 'SKU-0010', 1, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (15, 3, 'SKU-0008', 9, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (16, 1, 'SKU-0007', 2, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (16, 2, 'SKU-0008', 7, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (16, 3, 'SKU-0001', 4, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (16, 4, 'SKU-0002', 4, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (17, 1, 'SKU-0006', 10, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (18, 1, 'SKU-0010', 3, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (19, 1, 'SKU-0010', 1, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (19, 2, 'SKU-0002', 4, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (19, 3, 'SKU-0010', 7, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (20, 1, 'SKU-0006', 10, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (20, 2, 'SKU-0006', 8, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (20, 3, 'SKU-0002', 2, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (21, 1, 'SKU-0008', 5, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (21, 2, 'SKU-0002', 3, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (21, 3, 'SKU-0002', 6, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (21, 4, 'SKU-0012', 5, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (22, 1, 'SKU-0009', 1, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (22, 2, 'SKU-0004', 9, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (23, 1, 'SKU-0009', 5, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (24, 1, 'SKU-0009', 6, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (24, 2, 'SKU-0003', 6, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (24, 3, 'SKU-0004', 9, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (25, 1, 'SKU-0011', 4, 9.95)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (25, 2, 'SKU-0010', 4, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (25, 3, 'SKU-0004', 7, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (26, 1, 'SKU-0009', 8, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (26, 2, 'SKU-0006', 1, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (27, 1, 'SKU-0005', 4, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (27, 2, 'SKU-0012', 10, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (27, 3, 'SKU-0006', 8, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (27, 4, 'SKU-0012', 6, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (28, 1, 'SKU-0002', 4, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (28, 2, 'SKU-0008', 4, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (29, 1, 'SKU-0010', 10, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (29, 2, 'SKU-0001', 8, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (29, 3, 'SKU-0011', 6, 9.95)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (29, 4, 'SKU-0011', 2, 9.95)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (30, 1, 'SKU-0012', 4, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (30, 2, 'SKU-0008', 3, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (30, 3, 'SKU-0007', 6, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (30, 4, 'SKU-0002', 7, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (31, 1, 'SKU-0012', 3, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (32, 1, 'SKU-0003', 10, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (33, 1, 'SKU-0010', 10, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (33, 2, 'SKU-0008', 6, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (34, 1, 'SKU-0001', 1, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (34, 2, 'SKU-0012', 2, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (35, 1, 'SKU-0007', 4, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (35, 2, 'SKU-0004', 1, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (36, 1, 'SKU-0009', 4, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (36, 2, 'SKU-0010', 6, 22.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (36, 3, 'SKU-0005', 9, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (37, 1, 'SKU-0012', 6, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (38, 1, 'SKU-0009', 3, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (38, 2, 'SKU-0009', 3, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (38, 3, 'SKU-0009', 9, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (38, 4, 'SKU-0001', 8, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (39, 1, 'SKU-0003', 3, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (40, 1, 'SKU-0009', 1, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (41, 1, 'SKU-0002', 9, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (41, 2, 'SKU-0001', 4, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (41, 3, 'SKU-0004', 5, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (41, 4, 'SKU-0001', 2, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (42, 1, 'SKU-0002', 8, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (43, 1, 'SKU-0012', 5, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (43, 2, 'SKU-0008', 9, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (44, 1, 'SKU-0012', 9, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (44, 2, 'SKU-0005', 9, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (45, 1, 'SKU-0007', 2, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (45, 2, 'SKU-0007', 8, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (46, 1, 'SKU-0007', 2, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (46, 2, 'SKU-0004', 5, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (47, 1, 'SKU-0003', 5, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (47, 2, 'SKU-0003', 8, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (47, 3, 'SKU-0004', 2, 29.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (48, 1, 'SKU-0011', 4, 9.95)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (48, 2, 'SKU-0003', 7, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (49, 1, 'SKU-0007', 4, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (49, 2, 'SKU-0006', 6, 15.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (49, 3, 'SKU-0002', 6, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (50, 1, 'SKU-0008', 1, 0.05)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (50, 2, 'SKU-0007', 6, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (50, 3, 'SKU-0009', 10, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (50, 4, 'SKU-0005', 9, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (51, 1, 'SKU-0002', 2, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (51, 2, 'SKU-0005', 5, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (52, 1, 'SKU-0003', 7, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (52, 2, 'SKU-0011', 5, 9.95)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (52, 3, 'SKU-0007', 3, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (53, 1, 'SKU-0012', 6, 24.00)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (53, 2, 'SKU-0002', 5, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (53, 3, 'SKU-0001', 3, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (53, 4, 'SKU-0007', 2, 0.10)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (54, 1, 'SKU-0005', 2, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (55, 1, 'SKU-0005', 2, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (56, 1, 'SKU-0009', 7, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (56, 2, 'SKU-0005', 10, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (56, 3, 'SKU-0003', 1, 0.75)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (57, 1, 'SKU-0002', 3, 12.50)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (57, 2, 'SKU-0005', 1, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (58, 1, 'SKU-0011', 5, 9.95)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (58, 2, 'SKU-0009', 4, 18.40)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (58, 3, 'SKU-0005', 8, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (59, 1, 'SKU-0005', 6, 7.25)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (59, 2, 'SKU-0001', 5, 4.99)
  insert into order_items (order_id, line_no, sku, quantity, unit_price) values (60, 1, 'SKU-0012', 9, 24.00)
  update orders set total = (select sum(quantity * unit_price) from order_items i where i.order_id = orders.id)
end
go
if not exists (select 1 from big_numbers)
begin
  declare @i int
  select @i = 1
  while @i <= 500
  begin
    insert into big_numbers (id, label, ratio) values (convert(bigint, @i) * 10000000000, 'row ' + convert(varchar, @i), @i / 7.0)
    select @i = @i + 1
  end
end
go
if object_id('order_summary') is not null drop view order_summary
go
create view order_summary as
  select o.id, c.first_name + ' ' + c.last_name as customer, o.placed_at, o.status, o.total,
    (select count(*) from order_items i where i.order_id = o.id) as lines
  from orders o join customers c on c.id = o.customer_id
go
if object_id('customer_orders') is not null drop procedure customer_orders
go
create procedure customer_orders @customer_id int, @status varchar(12) = null as
  select * from orders where customer_id = @customer_id and (@status is null or status = @status)
  order by placed_at desc
go
if object_id('orders_audit') is not null drop trigger orders_audit
go
create trigger orders_audit on orders for update as
  if update(status) print 'order status changed'
go
select 'customers' as tbl, count(*) as n from customers
union all select 'products', count(*) from products
union all select 'orders', count(*) from orders
union all select 'order_items', count(*) from order_items
union all select 'big_numbers', count(*) from big_numbers
go
