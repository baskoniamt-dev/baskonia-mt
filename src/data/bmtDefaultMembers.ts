import type {
  ClubBillingSettings,
  FederationItem,
  MemberDueRecord,
  MemberItem,
  SeasonTariff,
  SepaRemittanceRecord
} from '../lib/membersCore';

const FEDERATION_RATES_2027: SeasonTariff['federation_rates'] = {
  modalities: {
    t_recreativa: {
      estado: 25.67,
      estado_beneficiario: 16.24,
      pirineos: 44.66,
      pirineos_beneficiario: 25.73,
      mundo: 91.58,
      mundo_beneficiario: 49.19,
      fedme: 2.5,
      club_category: 'Infantil'
    },
    infantil: {
      estado: 25.67,
      estado_beneficiario: 16.24,
      pirineos: 44.66,
      pirineos_beneficiario: 25.73,
      mundo: 91.58,
      mundo_beneficiario: 49.19,
      fedme: 2.5,
      club_category: 'Infantil'
    },
    juvenil: {
      estado: 31.39,
      estado_beneficiario: 19.1,
      pirineos: 50.38,
      pirineos_beneficiario: 28.59,
      mundo: 97.3,
      mundo_beneficiario: 52.05,
      fedme: 8.0,
      club_category: 'Juvenil'
    },
    adulto: {
      estado: 95.91,
      pirineos: 114.9,
      mundo: 161.82,
      fedme: 15.5,
      club_category: 'Adulto'
    },
    beneficiario: {
      estado: 87.55,
      pirineos: 106.54,
      mundo: 153.46,
      fedme: 15.5,
      club_category: 'Adulto'
    },
    mayor65: {
      estado: 71.56,
      pirineos: 90.55,
      mundo: 137.47,
      fedme: 15.5,
      club_category: 'Adulto'
    },
    beneficiario65: {
      estado: 63.2,
      pirineos: 82.19,
      mundo: 129.11,
      fedme: 15.5,
      club_category: 'Adulto'
    }
  },
  addons: {
    esqui_alpino: 38.44,
    snow: 50.99,
    btt: 21.56,
    expediciones: 2065.62
  },
  procedures: {
    ampliacion: 3.5,
    duplicado: 3.5
  }
};

export const DEFAULT_TARIFFS: SeasonTariff[] = [
  {
    year: 2026,
    club_rates: {
      Adulto: 11,
      Juvenil: 2.5,
      Infantil: 2,
      SocioNuevo: 22
    },
    age_rules: {
      juvenil_from: 14,
      adulto_from: 18
    },
    federation_rates: structuredClone(FEDERATION_RATES_2027)
  },
  {
    year: 2027,
    club_rates: {
      Adulto: 11,
      Juvenil: 2.5,
      Infantil: 2,
      SocioNuevo: 22
    },
    age_rules: {
      juvenil_from: 14,
      adulto_from: 18
    },
    federation_rates: structuredClone(FEDERATION_RATES_2027)
  }
];

export const DEFAULT_BILLING_SETTINGS: ClubBillingSettings = {
  club_name: 'Baskonia Mendi Taldea',
  nif: 'G48001913',
  address: 'Doctor Fleming 2, 48970 Basauri (Bizkaia)',
  email: 'BaskoniaMT@gmail.com',
  iban: 'ES6000491500051234567892',
  bic: 'BSCHESMMXXX',
  creditor_id: 'ES85000G48001913',
  last_member_number: 3186,
  first_season_year: 1997,
  mask_iban_on_exports: false
};

export const DEFAULT_MEMBERS: MemberItem[] = [
  {
    id: 'mem-3172',
    member_number: 3172,
    first_name: 'ANE',
    last_name_1: 'ETXEBARRIA',
    last_name_2: 'BILBAO',
    dni: '78912345K',
    birth_date: '1989-04-12',
    gender: 'Femenino',
    address: 'KARELAGAÑA KALEA 14, 3B',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '944491122',
    mobile: '688123456',
    email: 'ane.etxebarria@example.com',
    basauri_kirolak_pass: true,
    join_date: '2016-01-15',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: true,
    iban: 'ES9121000418450200051332',
    account_holder: '',
    mandate_ref: 'BMT003172',
    mandate_date: '2016-01-15',
    notes: 'Suele ayudar en salidas de Pirineos.'
  },
  {
    id: 'mem-3173',
    member_number: 3173,
    first_name: 'JON',
    last_name_1: 'AGIRRE',
    last_name_2: 'ZABALA',
    dni: '45678912L',
    birth_date: '1987-11-23',
    gender: 'Masculino',
    address: 'NAGUSIA KALEA 28, 2C',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '',
    mobile: '644987654',
    email: 'jon.agirre@example.com',
    basauri_kirolak_pass: false,
    join_date: '2015-03-10',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: true,
    iban: 'ES6621000418401234567891',
    account_holder: '',
    mandate_ref: 'BMT003173',
    mandate_date: '2015-03-10',
    notes: ''
  },
  {
    id: 'mem-3174',
    member_number: 3174,
    first_name: 'MIKEL',
    last_name_1: 'URIARTE',
    last_name_2: 'GOIKOETXEA',
    dni: '16089234A',
    birth_date: '2011-06-19',
    gender: 'Masculino',
    address: 'ARIZGOITI PLAZA 4, 4A',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '',
    mobile: '677223344',
    email: 'mikel.uriarte@example.com',
    basauri_kirolak_pass: true,
    join_date: '2021-02-04',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: true,
    iban: 'ES7620770024003102575766',
    account_holder: 'NEREA GOIKOETXEA',
    mandate_ref: 'BMT003174',
    mandate_date: '2021-02-04',
    notes: 'Menor · titular cuenta la amatxu.'
  },
  {
    id: 'mem-3175',
    member_number: 3175,
    first_name: 'JUNE',
    last_name_1: 'ETXEBARRIA',
    last_name_2: 'AGIRRE',
    dni: '79012344B',
    birth_date: '2017-05-08',
    gender: 'Femenino',
    address: 'KARELAGAÑA KALEA 14, 3B',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '',
    mobile: '688123456',
    email: 'ane.etxebarria@example.com',
    basauri_kirolak_pass: true,
    join_date: '2023-01-12',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: true,
    iban: 'ES9121000418450200051332',
    account_holder: 'ANE ETXEBARRIA BILBAO',
    mandate_ref: 'BMT003175',
    mandate_date: '2023-01-12',
    notes: 'Infantil · tarifa beneficiario.'
  },
  {
    id: 'mem-3176',
    member_number: 3176,
    first_name: 'KARMELO',
    last_name_1: 'LARRINAGA',
    last_name_2: 'SOLAUN',
    dni: '14567890C',
    birth_date: '1957-09-30',
    gender: 'Masculino',
    address: 'KALERO AUZOA 9, 1D',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '944260877',
    mobile: '619440211',
    email: 'karmelo.larrinaga@example.com',
    basauri_kirolak_pass: false,
    join_date: '1999-01-20',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: true,
    iban: 'ES1720852066623456789011',
    account_holder: '',
    mandate_ref: 'BMT003176',
    mandate_date: '2009-10-31',
    notes: 'Socio veterano · >65 años.'
  },
  {
    id: 'mem-3177',
    member_number: 3177,
    first_name: 'MAIALEN',
    last_name_1: 'URRUTIA',
    last_name_2: 'LANDA',
    dni: '45892311X',
    birth_date: '1994-03-14',
    gender: 'Femenino',
    address: 'SAN MIGEL AUZOA 12, 2B',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '',
    mobile: '656781234',
    email: 'maialen.urrutia@example.com',
    basauri_kirolak_pass: true,
    join_date: '2019-04-02',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: false,
    iban: '',
    account_holder: '',
    mandate_ref: '',
    mandate_date: '',
    notes: 'Paga los miércoles en sede.'
  },
  {
    id: 'mem-3178',
    member_number: 3178,
    first_name: 'IKER',
    last_name_1: 'ZUBIZARRETA',
    last_name_2: 'ARANA',
    dni: '16077412B',
    birth_date: '1991-08-22',
    gender: 'Masculino',
    address: 'AUTONOMIA KALEA 52, 5I',
    postal_code: '48012',
    city: 'BILBO',
    province: 'BIZKAIA',
    phone: '',
    mobile: '688991100',
    email: 'iker.zubi@example.com',
    basauri_kirolak_pass: false,
    join_date: '2022-01-19',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: true,
    iban: 'ES1200491500051234560000',
    account_holder: '',
    mandate_ref: 'BMT003178',
    mandate_date: '2022-01-19',
    notes: 'Revisar IBAN (devuelto o dígito de control erróneo).'
  },
  {
    id: 'mem-3179',
    member_number: 3179,
    first_name: 'LEIRE',
    last_name_1: 'MENDIETA',
    last_name_2: 'OROZKO',
    dni: '78945123Z',
    birth_date: '1985-12-03',
    gender: 'Femenino',
    address: 'BIDEBIETA KALEA 7, 1C',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '',
    mobile: '635112299',
    email: 'leire.mendieta@example.com',
    basauri_kirolak_pass: false,
    join_date: '2020-02-05',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: false,
    iban: '',
    account_holder: '',
    mandate_ref: '',
    mandate_date: '',
    notes: ''
  },
  {
    id: 'mem-3180',
    member_number: 3180,
    first_name: 'ANDER',
    last_name_1: 'OTXOA',
    last_name_2: 'MENDIZABAL',
    dni: '72745611R',
    birth_date: '1973-07-17',
    gender: 'Masculino',
    address: 'ELIZALDE KALEA 3',
    postal_code: '48960',
    city: 'GALDAKAO',
    province: 'BIZKAIA',
    phone: '',
    mobile: '609887711',
    email: 'ander.otxoa@example.com',
    basauri_kirolak_pass: false,
    join_date: '2012-01-10',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: true,
    iban: 'ES8021000008450200051332',
    account_holder: '',
    mandate_ref: 'BMT003180',
    mandate_date: '2012-01-10',
    notes: ''
  },
  {
    id: 'mem-3181',
    member_number: 3181,
    first_name: 'BEGOÑA',
    last_name_1: 'TXURRUKA',
    last_name_2: 'BELAUSTEGI',
    dni: '14911223E',
    birth_date: '1960-02-26',
    gender: 'Femenino',
    address: 'KALERO AUZOA 9, 1D',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '944260877',
    mobile: '619440212',
    email: 'begona.txurruka@example.com',
    basauri_kirolak_pass: true,
    join_date: '2004-03-01',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: true,
    iban: 'ES1720852066623456789011',
    account_holder: '',
    mandate_ref: 'BMT003181',
    mandate_date: '2009-10-31',
    notes: 'Convive con nº 3176 · Beneficiario +65.'
  },
  {
    id: 'mem-3182',
    member_number: 3182,
    first_name: 'UNAI',
    last_name_1: 'BERRIO',
    last_name_2: 'SANTAMARIA',
    dni: '78955441T',
    birth_date: '2002-10-05',
    gender: 'Masculino',
    address: 'BASOZELAI KALEA 18, 2A',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '',
    mobile: '688400500',
    email: 'unai.berrio@example.com',
    basauri_kirolak_pass: false,
    join_date: '2024-01-17',
    leave_date: '',
    category_manual: false,
    category: '',
    direct_debit: false,
    iban: '',
    account_holder: '',
    mandate_ref: '',
    mandate_date: '',
    notes: ''
  },
  {
    id: 'mem-3183',
    member_number: 3183,
    first_name: 'ARITZ',
    last_name_1: 'ALONSO',
    last_name_2: 'GOROSTIZA',
    dni: '30678123D',
    birth_date: '1981-01-29',
    gender: 'Masculino',
    address: 'POZOKOETXE KALEA 21',
    postal_code: '48970',
    city: 'BASAURI',
    province: 'BIZKAIA',
    phone: '',
    mobile: '622334455',
    email: 'aritz.alonso@example.com',
    basauri_kirolak_pass: false,
    join_date: '2014-05-11',
    leave_date: '2024-12-31',
    category_manual: false,
    category: '',
    direct_debit: false,
    iban: '',
    account_holder: '',
    mandate_ref: '',
    mandate_date: '',
    notes: 'Baja por traslado laboral.'
  }
];

function seedHistoricalDues(): MemberDueRecord[] {
  const rows: MemberDueRecord[] = [];
  const years = [2021, 2022, 2023, 2024, 2025, 2026];
  for (const m of DEFAULT_MEMBERS) {
    const joinY = +m.join_date.slice(0, 4);
    const leaveY = m.leave_date ? +m.leave_date.slice(0, 4) : 9999;
    for (const y of years) {
      if (y < joinY || y > leaveY) continue;
      // En 2026 dejamos algunos pendientes y 1 devuelto para probar las 3 bandejas de SEPA/cobros
      if (y === 2026) {
        if (m.member_number === 3178) {
          rows.push({
            id: `due-${m.id}-${y}`,
            member_id: m.id,
            year: y,
            status: 'returned',
            amount_eur: 11,
            category_snapshot: 'Adulto',
            paid_at: '2026-02-05',
            payment_method: 'remesa',
            remittance_id: 'rem-2026-01',
            return_reason: 'IBAN incorrecto / cuenta cancelada'
          });
          continue;
        }
        if ([3173, 3174, 3177, 3179, 3180, 3182].includes(m.member_number || 0)) {
          continue; // pendiente en 2026
        }
      }
      const birthY = m.birth_date ? +m.birth_date.slice(0, 4) : 1990;
      const age = y - birthY;
      const cat = age >= 18 ? 'Adulto' : age >= 14 ? 'Juvenil' : 'Infantil';
      const amt = cat === 'Adulto' ? 11 : cat === 'Juvenil' ? 2.5 : 2;
      rows.push({
        id: `due-${m.id}-${y}`,
        member_id: m.id,
        year: y,
        status: 'paid',
        amount_eur: amt,
        category_snapshot: cat,
        paid_at: `${y}-02-05`,
        payment_method: m.direct_debit ? 'remesa' : 'efectivo',
        remittance_id: m.direct_debit && y === 2025 ? 'rem-2025-01' : undefined
      });
    }
  }
  return rows;
}

export const DEFAULT_MEMBER_DUES: MemberDueRecord[] = seedHistoricalDues();

export const DEFAULT_SEPA_REMITTANCES: SepaRemittanceRecord[] = [
  {
    id: 'rem-2025-01',
    year: 2025,
    collection_date: '2025-02-05',
    concept: 'Cuota socio 2025 Baskonia Mendi Taldea',
    receipts_count: 6,
    total_eur: 48.5,
    status: 'generated',
    items_snapshot: [
      {
        member_id: 'mem-3172',
        member_number: 3172,
        name: 'ANE ETXEBARRIA BILBAO',
        iban: 'ES9121000418450200051332',
        mandate_ref: 'BMT003172',
        mandate_date: '2016-01-15',
        amount_eur: 11
      },
      {
        member_id: 'mem-3173',
        member_number: 3173,
        name: 'JON AGIRRE ZABALA',
        iban: 'ES6621000418401234567891',
        mandate_ref: 'BMT003173',
        mandate_date: '2015-03-10',
        amount_eur: 11
      },
      {
        member_id: 'mem-3174',
        member_number: 3174,
        name: 'NEREA GOIKOETXEA',
        iban: 'ES7620770024003102575766',
        mandate_ref: 'BMT003174',
        mandate_date: '2021-02-04',
        amount_eur: 2.5
      },
      {
        member_id: 'mem-3175',
        member_number: 3175,
        name: 'ANE ETXEBARRIA BILBAO',
        iban: 'ES9121000418450200051332',
        mandate_ref: 'BMT003175',
        mandate_date: '2023-01-12',
        amount_eur: 2
      },
      {
        member_id: 'mem-3176',
        member_number: 3176,
        name: 'KARMELO LARRINAGA SOLAUN',
        iban: 'ES1720852066623456789011',
        mandate_ref: 'BMT003176',
        mandate_date: '2009-10-31',
        amount_eur: 11
      },
      {
        member_id: 'mem-3181',
        member_number: 3181,
        name: 'BEGOÑA TXURRUKA BELAUSTEGI',
        iban: 'ES1720852066623456789011',
        mandate_ref: 'BMT003181',
        mandate_date: '2009-10-31',
        amount_eur: 11
      }
    ],
    created_at: '2025-01-29T18:45:00Z'
  }
];

export const DEFAULT_FEDERATIONS: FederationItem[] = [
  {
    id: 'fed-2027-01',
    member_id: 'mem-3172',
    year: 2027,
    order_number: 1,
    is_new_member: false,
    basauri_kirolak_pass: true,
    modality: 'adulto',
    is_beneficiary_minor: false,
    scope: 'pirineos',
    fedme: true,
    addons: [],
    club_fee_eur: 11,
    federation_fee_eur: 130.4,
    total_eur: 141.4,
    status: 'processed_emf',
    paid_at: '2026-12-02',
    payment_method: 'efectivo',
    guardian_signature_required: false,
    amendments: [],
    notes: 'Recogida tarjeta en sede.',
    created_at: '2026-12-02T19:15:00Z'
  },
  {
    id: 'fed-2027-02',
    member_id: 'mem-3175',
    year: 2027,
    order_number: 2,
    is_new_member: false,
    basauri_kirolak_pass: true,
    modality: 'infantil',
    is_beneficiary_minor: true,
    scope: 'pirineos',
    fedme: true,
    addons: [],
    club_fee_eur: 2,
    federation_fee_eur: 28.23,
    total_eur: 30.23,
    status: 'paid',
    paid_at: '2026-12-02',
    payment_method: 'efectivo',
    guardian_signature_required: true,
    amendments: [],
    notes: 'Autorización firmada por Ane Etxebarria.',
    created_at: '2026-12-02T19:18:00Z'
  },
  {
    id: 'fed-2027-03',
    member_id: 'mem-3174',
    year: 2027,
    order_number: 3,
    is_new_member: false,
    basauri_kirolak_pass: true,
    modality: 'juvenil',
    is_beneficiary_minor: false,
    scope: 'estado',
    fedme: false,
    addons: ['btt'],
    club_fee_eur: 2.5,
    federation_fee_eur: 52.95,
    total_eur: 55.45,
    status: 'requested',
    paid_at: '',
    payment_method: 'efectivo',
    guardian_signature_required: true,
    amendments: [],
    notes: 'Pendiente firma padre/madre el próximo miércoles.',
    created_at: '2026-12-09T19:40:00Z'
  },
  {
    id: 'fed-2027-04',
    member_id: 'mem-3181',
    year: 2027,
    order_number: 4,
    is_new_member: false,
    basauri_kirolak_pass: true,
    modality: 'beneficiario65',
    is_beneficiary_minor: false,
    scope: 'estado',
    fedme: true,
    addons: [],
    club_fee_eur: 11,
    federation_fee_eur: 78.7,
    total_eur: 89.7,
    status: 'delivered',
    paid_at: '2026-11-25',
    payment_method: 'transferencia',
    guardian_signature_required: false,
    amendments: [],
    notes: 'Beneficiaria de Karmelo (nº 3176).',
    created_at: '2026-11-25T19:05:00Z'
  }
];
