-- ============================================================================
-- MOJO KITCHEN: SISTEM PEMESANAN KATERING BERBASIS WEBSITE 
-- Data Dummy
-- ============================================================================

-- ===== TABEL =====
CREATE TABLE users (
    user_id         INT          NOT NULL,
    user_name       VARCHAR(100) NOT NULL,
    email           VARCHAR(150) NOT NULL UNIQUE,
    phone           VARCHAR(20),
    password_hash   VARCHAR(255) NOT NULL,
    user_role       VARCHAR(20)  NOT NULL DEFAULT 'Customer' CHECK (user_role IN ('Customer', 'Courier', 'Admin')),
    record_status   VARCHAR(20)  NOT NULL DEFAULT 'Active' CHECK (record_status IN ('Active', 'Inactive')),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id)
);

CREATE TABLE category (
    category_id     INT          NOT NULL,
    category_name   VARCHAR(100) NOT NULL,
    description     TEXT,
    record_status   VARCHAR(20)  NOT NULL DEFAULT 'Active' CHECK (record_status IN ('Active', 'Inactive')),
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (category_id)
);

CREATE TABLE menu (
    menu_id         INT           NOT NULL,
    category_id     INT           NOT NULL,
    menu_name       VARCHAR(150)  NOT NULL,
    description     TEXT,
    price           NUMERIC(12,2) NOT NULL CHECK (price >= 0),
    image           VARCHAR(255),
    stock           INT           NOT NULL DEFAULT 0 CHECK (stock >= 0),
    minimum_order   INT           NOT NULL DEFAULT 1 CHECK (minimum_order > 0),
    record_status   VARCHAR(20)   NOT NULL DEFAULT 'Active' CHECK (record_status IN ('Active', 'Inactive')),
    created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (menu_id),
    FOREIGN KEY (category_id) REFERENCES category(category_id)
);

CREATE TABLE address (
    address_id      INT          NOT NULL,
    user_id         INT          NOT NULL,
    address_label   VARCHAR(50)  NOT NULL DEFAULT 'Rumah',
    recipient_name  VARCHAR(100) NOT NULL,
    phone           VARCHAR(20),
    full_address    TEXT         NOT NULL,
    city            VARCHAR(100) NOT NULL,
    district        VARCHAR(100),
    postal_code     VARCHAR(10),
    coordinate      POINT,
    PRIMARY KEY (address_id),
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE coupon (
    coupon_id        INT           NOT NULL,
    coupon_code      VARCHAR(50)   NOT NULL UNIQUE,
    coupon_name      VARCHAR(100)  NOT NULL,
    discount_type    VARCHAR(20)   NOT NULL CHECK (discount_type IN ('Percentage', 'Fixed')),
    discount_value   NUMERIC(12,2) NOT NULL CHECK (discount_value >= 0),
    minimum_purchase NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (minimum_purchase >= 0),
    start_date       TIMESTAMP     NOT NULL,
    end_date         TIMESTAMP     NOT NULL CHECK (end_date >= start_date),
    record_status    VARCHAR(20)   NOT NULL DEFAULT 'Active' CHECK (record_status IN ('Active', 'Inactive')),
    PRIMARY KEY (coupon_id)
);

CREATE TABLE orders (
    order_id        INT           NOT NULL,
    order_number    VARCHAR(30)   NOT NULL UNIQUE,
    user_id         INT           NOT NULL,
    address_id      INT           NOT NULL,
    coupon_id       INT,
    order_date      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    delivery_date   DATE          NOT NULL,
    delivery_time   TIME          NOT NULL,
    subtotal        NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
    delivery_fee    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
    tax_amount      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    total_amount    NUMERIC(12,2) NOT NULL CHECK (total_amount >= 0 AND total_amount = subtotal + delivery_fee + tax_amount - discount_amount),
    order_status    VARCHAR(30)   NOT NULL DEFAULT 'Pending' CHECK (order_status IN ('Pending', 'Paid', 'Preparing', 'On Delivery', 'Completed', 'Cancelled')),
    order_notes     TEXT,
    created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (order_id),
    FOREIGN KEY (user_id)    REFERENCES users(user_id),
    FOREIGN KEY (address_id) REFERENCES address(address_id),
    FOREIGN KEY (coupon_id)  REFERENCES coupon(coupon_id)
);

CREATE TABLE order_item (
    order_item_id   INT           NOT NULL,
    order_id        INT           NOT NULL,
    menu_id         INT           NOT NULL,
    quantity        INT           NOT NULL CHECK (quantity > 0),
    price           NUMERIC(12,2) NOT NULL CHECK (price >= 0),
    subtotal        NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0 AND subtotal = quantity * price),
    notes           TEXT,
    PRIMARY KEY (order_item_id),
    FOREIGN KEY (order_id) REFERENCES orders(order_id),
    FOREIGN KEY (menu_id)  REFERENCES menu(menu_id)
);

CREATE TABLE payment (
    payment_id      INT           NOT NULL,
    order_id        INT           NOT NULL,
    payment_date    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    transaction_id  VARCHAR(100)  NOT NULL UNIQUE,
    proof_image     VARCHAR(255),
    amount          NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
    payment_method  VARCHAR(30)   NOT NULL CHECK (payment_method IN ('Bank Transfer', 'QRIS', 'Cash on Delivery')),
    payment_status  VARCHAR(20)   NOT NULL DEFAULT 'Pending' CHECK (payment_status IN ('Pending', 'Paid', 'Rejected')),
    PRIMARY KEY (payment_id),
    FOREIGN KEY (order_id) REFERENCES orders(order_id)
);

CREATE TABLE delivery (
    delivery_id     INT          NOT NULL,
    order_id        INT          NOT NULL,
    user_id         INT          NOT NULL,
    assigned_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    picked_up_at    TIMESTAMP    CHECK (picked_up_at >= assigned_at),
    delivered_at    TIMESTAMP    CHECK (delivered_at >= picked_up_at),
    delivery_status VARCHAR(30)  NOT NULL DEFAULT 'Pending' CHECK (delivery_status IN ('Pending', 'Out For Delivery', 'Delivered')),
    proof_image     VARCHAR(255),
    delivery_notes  TEXT,
    PRIMARY KEY (delivery_id),
    FOREIGN KEY (order_id) REFERENCES orders(order_id),
    FOREIGN KEY (user_id)  REFERENCES users(user_id)
);

CREATE TABLE cart (
    cart_id         INT          NOT NULL,
    user_id         INT          NOT NULL UNIQUE,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (cart_id),
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE cart_item (
    cart_item_id    INT           NOT NULL,
    cart_id         INT           NOT NULL,
    menu_id         INT           NOT NULL,
    quantity        INT           NOT NULL CHECK (quantity > 0),
    notes           TEXT,
    PRIMARY KEY (cart_item_id),
    FOREIGN KEY (cart_id) REFERENCES cart(cart_id),
    FOREIGN KEY (menu_id) REFERENCES menu(menu_id)
);

CREATE TABLE review (
    review_id       INT          NOT NULL,
    order_id        INT          NOT NULL UNIQUE,
    rating          SMALLINT     NOT NULL CHECK (rating BETWEEN 1 AND 5),
    review_comment  TEXT,
    created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (review_id),
    FOREIGN KEY (order_id) REFERENCES orders(order_id)
);

CREATE TABLE reservation (
    reservation_id     INT           NOT NULL,
    reservation_code   VARCHAR(30)   NOT NULL UNIQUE,
    user_id            INT           NOT NULL,
    menu_id            INT           NOT NULL,
    occasion           VARCHAR(100)  NOT NULL,
    event_date         DATE          NOT NULL,
    event_time         TIME          NOT NULL,
    guest_count        INT           NOT NULL CHECK (guest_count > 0),
    subtotal           NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
    tax_amount         NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount       NUMERIC(12,2) NOT NULL CHECK (total_amount >= 0 AND total_amount = subtotal + tax_amount),
    special_notes      TEXT,
    reservation_status VARCHAR(20)   NOT NULL DEFAULT 'Pending' CHECK (reservation_status IN ('Pending', 'Confirmed', 'Completed', 'Cancelled')),
    created_at         TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (reservation_id),
    FOREIGN KEY (user_id) REFERENCES users(user_id),
    FOREIGN KEY (menu_id) REFERENCES menu(menu_id)
);

-- ===== VIEW =====
CREATE VIEW v_ringkasan_pesanan AS
SELECT o.order_number, o.order_date, u.user_name AS nama_pelanggan, o.order_status,
       o.subtotal, o.delivery_fee, o.tax_amount, o.discount_amount, o.total_amount,
       p.payment_method, p.payment_status, d.delivery_status
FROM orders o
JOIN users u ON u.user_id = o.user_id
LEFT JOIN payment p ON p.order_id = o.order_id
LEFT JOIN delivery d ON d.order_id = o.order_id;

CREATE VIEW v_penjualan_menu AS
SELECT m.menu_id, m.menu_name, c.category_name,
       COALESCE(SUM(oi.quantity), 0) AS total_porsi,
       COALESCE(SUM(oi.subtotal), 0) AS total_pendapatan
FROM menu m
JOIN category c ON c.category_id = m.category_id
LEFT JOIN order_item oi
       ON oi.menu_id = m.menu_id
      AND oi.order_id IN (SELECT order_id FROM payment WHERE payment_status = 'Paid')
GROUP BY m.menu_id, m.menu_name, c.category_name;

-- ===== DATA UJI DUMMY =====
-- users (3 Customer, 1 Courier, 1 Admin)
INSERT INTO users (user_id, user_name, email, phone, password_hash, user_role, record_status, created_at, updated_at) VALUES
(1, 'Budi Santoso',  'budi.santoso@example.com',  '0812-0000-0001', 'hashed_pw_demo_1', 'Customer', 'Active', '2026-09-01 08:00:00', '2026-09-01 08:00:00'),
(2, 'Siti Rahma',    'siti.rahma@example.com',    '0812-0000-0002', 'hashed_pw_demo_2', 'Customer', 'Active', '2026-09-01 08:05:00', '2026-09-01 08:05:00'),
(3, 'Dimas Pratama', 'dimas.pratama@example.com', '0812-0000-0003', 'hashed_pw_demo_3', 'Customer', 'Active', '2026-09-01 08:10:00', '2026-09-01 08:10:00'),
(4, 'Raka Wijaya',   'kurir01@mojokitchen.test',  '0812-0000-0004', 'hashed_pw_demo_4', 'Courier',  'Active', '2026-09-01 08:15:00', '2026-09-01 08:15:00'),
(5, 'Admin Demo',    'admin@mojokitchen.test',    '0812-0000-0005', 'hashed_pw_demo_5', 'Admin',    'Active', '2026-09-01 08:20:00', '2026-09-01 08:20:00');

-- category (4 kategori persis sesuai UI Menu & Admin Menu)
INSERT INTO category (category_id, category_name, description, record_status, created_at, updated_at) VALUES
(1, 'Packages',          'Paket tumpeng dan katering lengkap untuk acara spesial', 'Active', '2026-09-01 09:00:00', '2026-09-01 09:00:00'),
(2, 'Main Dishes',       'Hidangan utama dan nasi kotak katering',                 'Active', '2026-09-01 09:00:00', '2026-09-01 09:00:00'),
(3, 'Side Dishes',       'Lauk pauk dan pelengkap tambahan',                       'Active', '2026-09-01 09:00:00', '2026-09-01 09:00:00'),
(4, 'Special Pre-Order', 'Menu spesial pre-order khas Mojo Kitchen',               'Active', '2026-09-01 09:00:00', '2026-09-01 09:00:00');

-- menu (5 menu utama sesuai UI Homepage, Menu, dan Reservation)
INSERT INTO menu (menu_id, category_id, menu_name, description, price, image, stock, minimum_order, record_status, created_at, updated_at) VALUES
(1, 1, 'Tumpeng Nusantara Packages', 'Paket tumpeng deluxe lengkap dengan aneka lauk khas Nusantara', 500000.00, 'tumpeng-nusantara.jpg',   20, 1,  'Active', '2026-09-01 09:10:00', '2026-09-01 09:10:00'),
(2, 4, 'Tumpeng Nasi Kuning',        'Tumpeng nasi kuning harum dengan lauk pendamping tradisional',  150000.00, 'tumpeng-nasi-kuning.jpg', 30, 1,  'Active', '2026-09-01 09:10:00', '2026-09-01 09:10:00'),
(3, 1, 'Mini Tumpeng Personal',      'Tumpeng mini porsi personal untuk perayaan intim',               85000.00, 'mini-tumpeng.jpg',        50, 5,  'Active', '2026-09-01 09:10:00', '2026-09-01 09:10:00'),
(4, 2, 'Nasi Kuning Box',            'Nasi kuning bento box premium dengan pilihan lauk',             200000.00, 'nasi-kuning-box.jpg',    100, 1,  'Active', '2026-09-01 09:10:00', '2026-09-01 09:10:00'),
(5, 4, 'Galantine',                  'Daging galantine lembut dengan saus halus dan sayuran',          50000.00, 'galantine.jpg',           40, 1,  'Active', '2026-09-01 09:10:00', '2026-09-01 09:10:00');

-- address
INSERT INTO address (address_id, user_id, address_label, recipient_name, phone, full_address, city, district, postal_code, coordinate) VALUES
(1, 1, 'Rumah',  'Budi Santoso',  '0812-0000-0001', 'Jl. Melati No. 10, Blok A',               'Kota Demo', 'Kecamatan Utara',   '65112', '(112.6001,-7.9001)'),
(2, 2, 'Rumah',  'Siti Rahma',    '0812-0000-0002', 'Jl. Anggrek Simulasi No. 25, Kav. 3',     'Kota Demo', 'Kecamatan Tengah',  '65113', '(112.6002,-7.9002)'),
(3, 3, 'Rumah',  'Dimas Pratama', '0812-0000-0003', 'Perumahan Contoh Blok C No. 12',          'Kota Demo', 'Kecamatan Selatan', '65114', '(112.6003,-7.9003)'),
(4, 1, 'Kantor', 'Budi Santoso',  '0812-0000-0001', 'Gedung Demo Lt. 3, Jl. Contoh No. 5',     'Kota Demo', 'Kecamatan Timur',   '65115', '(112.6004,-7.9004)'),
(5, 2, 'Kantor', 'Siti Rahma',    '0812-0000-0002', 'Menara Simulasi No. 88, Kawasan Bisnis',  'Kota Demo', 'Kecamatan Barat',   '65116', '(112.6005,-7.9005)');

-- coupon (termasuk kode MOJO10 dan TUMPENG50 sesuai UI Cart/Payment)
INSERT INTO coupon (coupon_id, coupon_code, coupon_name, discount_type, discount_value, minimum_purchase, start_date, end_date, record_status) VALUES
(1, 'MOJO10',    'Diskon 10 Persen Mojo',            'Percentage', 10.00,    100000.00, '2026-09-01 00:00:00', '2026-12-31 23:59:59', 'Active'),
(2, 'TUMPENG50', 'Potongan Paket Tumpeng 50 Ribu',   'Fixed',      50000.00, 400000.00, '2026-09-01 00:00:00', '2026-12-31 23:59:59', 'Active'),
(3, 'HEMAT25K',  'Potongan 25 Ribu',                 'Fixed',      25000.00, 150000.00, '2026-09-01 00:00:00', '2026-12-31 23:59:59', 'Active'),
(4, 'PROMO15',   'Promo Spesial 15 Persen',          'Percentage', 15.00,    250000.00, '2026-09-01 00:00:00', '2026-12-31 23:59:59', 'Active'),
(5, 'PROMOLAMA', 'Promo Kadaluarsa',                 'Fixed',      20000.00, 100000.00, '2026-01-01 00:00:00', '2026-08-31 23:59:59', 'Inactive');

-- orders
INSERT INTO orders (order_id, order_number, user_id, address_id, coupon_id, order_date, delivery_date, delivery_time, subtotal, delivery_fee, tax_amount, discount_amount, total_amount, order_status, order_notes, created_at, updated_at) VALUES
(1, 'ORD-DEMO-001', 1, 1, 2,    '2026-09-10 09:00:00', '2026-09-12', '10:30:00', 500000.00, 40000.00, 54000.00, 50000.00, 544000.00, 'Completed',   'Titip ke resepsionis jika tidak di tempat', '2026-09-10 09:00:00', '2026-09-12 10:15:00'),
(2, 'ORD-DEMO-002', 2, 2, 3,    '2026-09-20 10:00:00', '2026-09-22', '11:30:00', 400000.00, 20000.00, 42000.00, 25000.00, 437000.00, 'Completed',   'Sertakan sendok plastik',                   '2026-09-20 10:00:00', '2026-09-22 11:00:00'),
(3, 'ORD-DEMO-003', 3, 3, NULL, '2026-10-05 14:00:00', '2026-10-07', '10:30:00', 300000.00, 20000.00, 32000.00, 0.00,     352000.00, 'Completed',   'Sambal dipisah',                            '2026-10-05 14:00:00', '2026-10-07 10:20:00'),
(4, 'ORD-DEMO-004', 1, 4, 1,    '2026-10-12 08:30:00', '2026-10-14', '11:00:00', 500000.00, 40000.00, 54000.00, 50000.00, 544000.00, 'On Delivery', 'Hubungi sebelum tiba di gedung',            '2026-10-12 08:30:00', '2026-10-14 09:00:00'),
(5, 'ORD-DEMO-005', 2, 5, NULL, '2026-10-15 09:00:00', '2026-10-18', '12:00:00', 425000.00, 20000.00, 44500.00, 0.00,     489500.00, 'Pending',     'Konfirmasi sebelum kirim',                  '2026-10-15 09:00:00', '2026-10-15 09:00:00');

-- order_item
INSERT INTO order_item (order_item_id, order_id, menu_id, quantity, price, subtotal, notes) VALUES
(1, 1, 1, 1,  500000.00, 500000.00, 'Hiasan tumpeng lengkap'),
(2, 2, 4, 2,  200000.00, 400000.00, 'Untuk rapat divisi'),
(3, 3, 2, 2,  150000.00, 300000.00, 'Tanpa terlalu pedas'),
(4, 4, 5, 10,  50000.00, 500000.00, 'Saus dipisah'),
(5, 5, 3, 5,   85000.00, 425000.00, 'Porsi personal acara kantor');

-- payment
INSERT INTO payment (payment_id, order_id, payment_date, transaction_id, proof_image, amount, payment_method, payment_status) VALUES
(1, 1, '2026-09-10 09:15:00', 'TRX-DEMO-001', 'bukti_demo_1.jpg', 544000.00, 'Bank Transfer',    'Paid'),
(2, 2, '2026-09-20 10:10:00', 'TRX-DEMO-002', 'bukti_demo_2.jpg', 437000.00, 'QRIS',             'Paid'),
(3, 3, '2026-10-07 10:20:00', 'TRX-DEMO-003', NULL,               352000.00, 'Cash on Delivery', 'Paid'),
(4, 4, '2026-10-12 08:45:00', 'TRX-DEMO-004', 'bukti_demo_4.jpg', 544000.00, 'QRIS',             'Paid'),
(5, 5, '2026-10-15 09:10:00', 'TRX-DEMO-005', NULL,               489500.00, 'Bank Transfer',    'Pending');

-- delivery
INSERT INTO delivery (delivery_id, order_id, user_id, assigned_at, picked_up_at, delivered_at, delivery_status, proof_image, delivery_notes) VALUES
(1, 1, 4, '2026-09-11 08:00:00', '2026-09-12 09:00:00', '2026-09-12 10:15:00', 'Delivered',        'proof_del_1.jpg', 'Diterima langsung oleh Budi Santoso'),
(2, 2, 4, '2026-09-21 08:00:00', '2026-09-22 10:00:00', '2026-09-22 11:00:00', 'Delivered',        'proof_del_2.jpg', 'Diterima resepsionis dalam kondisi baik'),
(3, 3, 4, '2026-10-06 08:00:00', '2026-10-07 09:30:00', '2026-10-07 10:20:00', 'Delivered',        'proof_del_3.jpg', 'Pembayaran COD lunas, paket lengkap'),
(4, 4, 4, '2026-10-13 08:00:00', '2026-10-14 09:00:00', NULL,                  'Out For Delivery', NULL,              'Kurir sedang menuju lokasi tujuan'),
(5, 5, 4, '2026-10-15 10:00:00', NULL,                  NULL,                  'Pending',          NULL,              'Menunggu verifikasi pembayaran');

-- cart (3 baris sesuai jumlah Customer aktif)
INSERT INTO cart (cart_id, user_id, created_at, updated_at) VALUES
(1, 1, '2026-10-14 08:00:00', '2026-10-14 08:00:00'),
(2, 2, '2026-10-14 09:00:00', '2026-10-14 09:00:00'),
(3, 3, '2026-10-15 08:00:00', '2026-10-15 08:00:00');

-- cart_item
INSERT INTO cart_item (cart_item_id, cart_id, menu_id, quantity, notes) VALUES
(1, 1, 2, 1, 'Rencana acara minggu depan'),
(2, 1, 5, 2, NULL),
(3, 2, 4, 2, 'Untuk rapat bulanan'),
(4, 3, 1, 1, 'Tanya ketersediaan tanggal'),
(5, 3, 3, 5, NULL);

-- review (3 baris sesuai pesanan yang sudah Completed)
INSERT INTO review (review_id, order_id, rating, review_comment, created_at, updated_at) VALUES
(1, 1, 5, 'Tumpeng sangat rapi, rasa autentik, dan pengiriman tepat waktu.', '2026-09-12 13:00:00', '2026-09-12 13:00:00'),
(2, 2, 5, 'Nasi kuning box enak dan porsinya pas untuk acara kantor.',       '2026-09-22 14:00:00', '2026-09-22 14:00:00'),
(3, 3, 4, 'Rasa enak, kurir ramah dan paket diterima dengan aman.',          '2026-10-07 13:30:00', '2026-10-07 13:30:00');

-- reservation (format Booking ID RES-DEMO-001 sesuai UI Reservation)
INSERT INTO reservation (reservation_id, reservation_code, user_id, menu_id, occasion, event_date, event_time, guest_count, subtotal, tax_amount, total_amount, special_notes, reservation_status, created_at, updated_at) VALUES
(1, 'RES-DEMO-001', 1, 1, 'Thanksgiving / Syukuran', '2026-09-25', '11:00:00', 50,  500000.00,  50000.00,  550000.00, 'Tanpa kacang untuk beberapa tamu', 'Completed', '2026-09-05 10:00:00', '2026-09-25 14:00:00'),
(2, 'RES-DEMO-002', 2, 4, 'Corporate Event',         '2026-10-20', '09:00:00', 80, 1000000.00, 100000.00, 1100000.00, 'Butuh penyajian tepat jam 08.30',  'Confirmed', '2026-10-01 11:00:00', '2026-10-02 09:00:00'),
(3, 'RES-DEMO-003', 3, 3, 'Birthday Celebration',    '2026-10-28', '16:00:00', 25,  425000.00,  42500.00,  467500.00, 'Dekorasi meja sederhana',          'Pending',   '2026-10-10 15:00:00', '2026-10-10 15:00:00'),
(4, 'RES-DEMO-004', 1, 1, 'Wedding / Engagement',    '2026-11-05', '08:30:00', 120, 2000000.00, 200000.00, 2200000.00, 'Request tambahan lauk ayam',      'Confirmed', '2026-10-12 13:00:00', '2026-10-13 10:00:00'),
(5, 'RES-DEMO-005', 2, 1, 'Family Gathering',        '2026-10-18', '13:00:00', 30,  500000.00,  50000.00,  550000.00, 'Jadwal dibatalkan oleh tamu',      'Cancelled', '2026-10-03 09:00:00', '2026-10-08 16:00:00');

-- ===== QUERY =====
-- 1. Peringkat menu terlaris di tiap kategori (hanya pesanan yang sudah dibayar)
WITH penjualan_menu AS (
    SELECT m.menu_id, m.category_id, m.menu_name,
           COALESCE(SUM(oi.quantity), 0) AS total_porsi,
           COALESCE(SUM(oi.subtotal), 0) AS total_pendapatan
    FROM menu m
    LEFT JOIN order_item oi
           ON oi.menu_id = m.menu_id
          AND oi.order_id IN (SELECT order_id FROM payment WHERE payment_status = 'Paid')
    GROUP BY m.menu_id, m.category_id, m.menu_name
)
SELECT c.category_name, pm.menu_name, pm.total_porsi, pm.total_pendapatan,
       RANK() OVER (PARTITION BY pm.category_id
                    ORDER BY pm.total_porsi DESC, pm.total_pendapatan DESC) AS peringkat_kategori
FROM penjualan_menu pm
JOIN category c ON c.category_id = pm.category_id
ORDER BY c.category_name, peringkat_kategori;

-- 2. Pelanggan dengan total belanja di atas rata-rata seluruh pelanggan
WITH belanja_pelanggan AS (
    SELECT u.user_id, u.user_name,
           COUNT(DISTINCT o.order_id) AS jumlah_pesanan,
           SUM(p.amount) AS total_belanja
    FROM users u
    JOIN orders o ON o.user_id = u.user_id
    JOIN payment p ON p.order_id = o.order_id
    WHERE u.user_role = 'Customer'
      AND p.payment_status = 'Paid'
    GROUP BY u.user_id, u.user_name
)
SELECT user_name, jumlah_pesanan, total_belanja,
       ROUND((SELECT AVG(total_belanja) FROM belanja_pelanggan), 2) AS rata_rata_belanja,
       total_belanja - ROUND((SELECT AVG(total_belanja) FROM belanja_pelanggan), 2) AS selisih_dari_rata_rata
FROM belanja_pelanggan
WHERE total_belanja > (SELECT AVG(total_belanja) FROM belanja_pelanggan)
ORDER BY total_belanja DESC;

-- 3. Rekap penjualan bulanan (pesanan dengan pembayaran Paid)
SELECT TO_CHAR(o.order_date, 'YYYY-MM') AS periode,
       COUNT(*) AS jumlah_pesanan,
       SUM(o.subtotal) AS total_kotor,
       SUM(o.delivery_fee) AS total_ongkir,
       SUM(o.tax_amount) AS total_pajak,
       SUM(o.discount_amount) AS total_diskon,
       SUM(o.total_amount) AS total_penjualan,
       ROUND(AVG(o.total_amount), 0) AS rata_rata_pesanan
FROM orders o
JOIN payment p ON p.order_id = o.order_id
WHERE p.payment_status = 'Paid'
GROUP BY TO_CHAR(o.order_date, 'YYYY-MM')
ORDER BY periode;

-- 4. Kinerja kurir: jumlah pengantaran selesai dan rata-rata durasi antar (menit)
SELECT u.user_name AS nama_kurir,
       COUNT(*) AS pengantaran_selesai,
       ROUND(AVG(EXTRACT(EPOCH FROM (d.delivered_at - d.picked_up_at)) / 60), 1) AS rata_rata_durasi_menit
FROM delivery d
JOIN users u ON u.user_id = d.user_id
WHERE d.delivery_status = 'Delivered'
GROUP BY u.user_id, u.user_name
ORDER BY pengantaran_selesai DESC;

-- 5. Efektivitas kupon: jumlah pemakaian dan total potongan pada pesanan yang tidak dibatalkan
SELECT cp.coupon_code, cp.coupon_name,
       COUNT(o.order_id) AS jumlah_dipakai,
       COALESCE(SUM(o.discount_amount), 0) AS total_potongan
FROM coupon cp
LEFT JOIN orders o
       ON o.coupon_id = cp.coupon_id
      AND o.order_status <> 'Cancelled'
GROUP BY cp.coupon_id, cp.coupon_code, cp.coupon_name
ORDER BY jumlah_dipakai DESC, cp.coupon_code;

-- 6. Rekap reservasi acara berdasarkan status, paket menu, dan total nilai reservasi
SELECT r.reservation_status,
       COUNT(r.reservation_id) AS jumlah_reservasi,
       SUM(r.guest_count) AS total_tamu,
       SUM(r.total_amount) AS total_nilai_reservasi
FROM reservation r
JOIN users u ON u.user_id = r.user_id
JOIN menu m ON m.menu_id = r.menu_id
GROUP BY r.reservation_status
ORDER BY jumlah_reservasi DESC;