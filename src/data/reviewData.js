/**
 * Mojo Kitchen Customer Reviews
 * Structured to mirror a PostgreSQL `review` table
 * (`review_id`, `customer_name`, `menu_ordered`, `rating`, `comment`, `avatar_url`, `created_at`).
 */
export const reviews = [
  {
    review_id: 1,
    customer_name: 'Budi Santoso',
    menu_ordered: 'Tumpeng Nusantara Package',
    rating: 5,
    comment:
      'Tumpeng Nusantara-nya luar biasa rapi dan wangi. Semua tamu di acara syukuran keluarga kami memuji rasa ayam bumbu rujak dan sambalnya yang pas banget.',
    avatar_url: '/images/avatar-review-1.svg',
    created_at: '2026-11-18',
  },
  {
    review_id: 2,
    customer_name: 'Siti Rahma',
    menu_ordered: 'Nasi Kuning Box',
    rating: 5,
    comment:
      'Pesan 60 Nasi Kuning Box untuk rapat kantor di Malang. Datang tepat waktu, masih hangat, porsinya mengenyangkan, dan kemasannya sangat bersih dan elegan.',
    avatar_url: '/images/avatar-review-2.svg',
    created_at: '2026-11-22',
  },
  {
    review_id: 3,
    customer_name: 'Dimas Pratama',
    menu_ordered: 'Mini Tumpeng Personal',
    rating: 5,
    comment:
      'Mini Tumpeng Personal dari Mojo Kitchen bikin acara ulang tahun ibu kami terasa sangat spesial. Presentasinya cantik dan lauk tradisionalnya terasa autentik.',
    avatar_url: '/images/avatar-review-3.svg',
    created_at: '2026-11-26',
  },
  {
    review_id: 4,
    customer_name: 'Citra Lestari',
    menu_ordered: 'Galantine & Pastel Tutup',
    rating: 5,
    comment:
      'Galantine dan Pastel Tutup-nya favorit keluarga kami! Sausnya lembut, isiannya melimpah, dan selalu konsisten enaknya setiap kali kami pre-order.',
    avatar_url: '/images/avatar-review-4.svg',
    created_at: '2026-11-30',
  },
  {
    review_id: 5,
    customer_name: 'Raka Wijaya',
    menu_ordered: 'Tumpeng Nasi Kuning',
    rating: 5,
    comment:
      'Pelayanan ramah dari konsultasi menu sampai pengantaran. Sate Komoh dan Mie Goreng Jawa sebagai lauk pendampingnya benar-benar bikin ketagihan.',
    avatar_url: '/images/avatar-review-5.svg',
    created_at: '2026-12-02',
  },
  {
    review_id: 6,
    customer_name: 'Nadia Putri',
    menu_ordered: 'Tumpeng Nusantara Package',
    rating: 5,
    comment:
      'Sudah langganan sejak lama untuk acara keluarga dan arisan di Malang. Kualitas bahan selalu segar dan rasanya tidak pernah mengecewakan.',
    avatar_url: '/images/avatar-review-6.svg',
    created_at: '2026-12-05',
  },
];
