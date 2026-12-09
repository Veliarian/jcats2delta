/**
 * Verified DELTA Monitor (APP-6D / DELTA OBJECTS.pdf) default SIDC mappings
 * for JCATS v17.1 equipment, UAVs, dismounted personnel, and aggregated units.
 *
 * Template SIDCs use identity '3' (Friend), context '0' (Reality), status '0' (Present).
 * Dynamic identity (Friend/Hostile/Neutral/Unknown), context, and status (Present/Damaged/Destroyed)
 * are injected per-entity at transform time via applyDynamicSidc().
 */

import { classifyBorderUnit } from './exerciseProfile.js';

// Exact mappings keyed by "PLATCLASS|UNITTYPE|SYMBOL" or fallback by "PLATCLASS|UNITTYPE"
export const EXACT_MAPPINGS = {
  // ===== PLATCLASS 310: Wheeled Vehicles, BTRs, Towed / Truck-Mounted Systems =====
  '310|120MM MTR': { sidc: '10031500321114030000', label: '120-мм міномет (колісний/возимий)' },
  '310|2-P-8': { sidc: '10031500351406000000', label: 'Причіп (2-П-8)' },
  '310|9P148': { sidc: '10031500321112020000', label: 'ПТРК 9П148 «Конкурс» (на БРДМ-2)' },
  '310|AC-66': { sidc: '10031500321409000000', label: 'Автоцистерна (АЦ-66)' },
  '310|AP-2': { sidc: '10031500321408000000', label: 'Спецмашина забезпечення АП-2 (ГАЗ-66)' },
  '310|BM-21': { sidc: '10031500321116020000', label: 'БМ-21 «Град» (122-мм РСЗВ)' },
  '310|BRDM-2': { sidc: '10031500321201100000', label: 'БРДМ-2 (легкий колісний бронеавтомобіль)' },
  '310|BTR-60PB': { sidc: '10031500321201030000', label: 'БТР-60ПБ (бронетранспортер)' },
  '310|BTR-80A': { sidc: '10031500321201030000', label: 'БТР-80А (бронетранспортер)' },
  '310|BTR-82A': { sidc: '10031500321201030000', label: 'БТР-82А (бронетранспортер)' },
  '310|CIV PICKUP': { sidc: '10031500001602010000', label: 'Пікап (цивільний)' },
  '310|GAZ-66': { sidc: '10031500321408000000', label: 'ГАЗ-66 (вантажівка підвищ. прохідності)' },
  '310|KAMAZ-5350': { sidc: '10031500321408000000', label: 'КамАЗ-5350 (вантажівка підвищ. прохідності)' },
  '310|KP-130': { sidc: '10031500351401000000', label: 'Польова кухня КП-130 (причіпна)' },
  '310|KRAZ 6322': { sidc: '10031500321408000000', label: 'КрАЗ-6322 (вантажівка підвищ. прохідності)' },
  '310|KRAZ-5233': { sidc: '10031500321408000000', label: 'КрАЗ-5233 (вантажівка підвищ. прохідності)' },
  '310|MTO-80': { sidc: '10031500321412000000', label: 'МТО-80 (майстерня тех. обслуговування)' },
  '310|MTO-AT': { sidc: '10031500321412000000', label: 'МТО-АТ (авторемонтна майстерня)' },
  '310|PAK-200': { sidc: '10031500321408000000', label: 'ПАК-200 (польова автокухня)' },
  '310|PZM-2': { sidc: '10031500321308010000', label: 'ПЗМ-2 (полкова землерийна машина)' },
  '310|R-149 BMRG': { sidc: '10031500321201020000', label: 'Р-149БМРГ (командно-штабна машина)' },
  '310|TMM-3': { sidc: '10031500321302000000', label: 'ТММ-3 (важкий механізований міст на авто)' },
  '310|TRM-A': { sidc: '10031500321412000000', label: 'ТРМ-А (танкоремонтна майстерня)' },
  '310|UAZ 3962': { sidc: '10031500001604020000', label: 'УАЗ-3962 («Буханка» / сан. авто)' },
  '310|URAL-4320 6x6': { sidc: '10031500321408000000', label: 'Урал-4320 6x6 (вантажівка)' },
  '310|URAL-FUEL': { sidc: '10031500321409000000', label: 'Урал-паливозаправник (ПММ)' },
  '310|ZU 23-2': { sidc: '10031500351105010000', label: 'ЗУ-23-2 (легка зенітна гармата)' },

  // ===== PLATCLASS 400: Dismounted Personnel & Crew-Served Weapons =====
  '400|120MM 2S12': { sidc: '10031500001114030000', label: '120-мм міномет 2С12 «Сані»' },
  '400|2B14 MTR 82MM': { sidc: '10031500001114020000', label: '82-мм міномет 2Б14 «Піднос»' },
  '400|9K38 IGLA': { sidc: '10031500001111000000', label: 'ПЗРК 9К38 «Ігла»' },
  '400|AGS-17': { sidc: '10032700001103120000', label: 'АГС-17 (розрахунок важкого гранатомета)' },
  '400|AT-13 METIS-M': { sidc: '10031500001112020000', label: 'ПТРК 9К115-2 «Метис-М»' },
  '400|MK19 GUNNER': { sidc: '10032700001103120000', label: 'Mk-19 (розрахунок важкого гранатомета)' },
  '400|RIFLEMAN AK-47': { sidc: '10032700001101010000', label: 'Стрілець АК-47 (піхотинець)' },
  '400|RIFLEMAN AK-74': { sidc: '10032700001101010000', label: 'Стрілець АК-74 (піхотинець)' },
  '400|RIFLEMAN AK-74 UR-83P': { sidc: '10032700001102010000', label: 'Сапер УР-83П (розмінування)' },
  '400|RIFLEMAN NSV-12.7': { sidc: '10032700001103080000', label: 'НСВ-12.7 «Утьос» (важкий кулемет)' },
  '400|RIFLEMAN PKM': { sidc: '10032700001103070000', label: 'Кулеметник ПКМ (середній кулемет)' },
  '400|RIFLEMAN RPG': { sidc: '10032700001103160000', label: 'Гранатометник РПГ (протитанковий)' },
  '400|RIFLEMAN RPK-74': { sidc: '10032700001103060000', label: 'Кулеметник РПК-74 (легкий кулемет)' },
  '400|RIFLEMAN SPG-9': { sidc: '10031500001108010000', label: 'СПГ-9 (легка безвідкатна гармата)' },
  '400|RIFLEMAN SVD': { sidc: '10032700001102090000', label: 'Снайпер СВД' },
  '400|RIFLEMAN SVD TV': { sidc: '10032700001102090000', label: 'Снайпер СВД (тепловізор)' },

  // ===== PLATCLASS 500 & 600: Tracked Armor, Tanks, SP Artillery, Combat Engineering =====
  '500|2S1 SP': { sidc: '10031500331109020000', label: 'САУ 2С1 «Гвоздика» (122-мм, гусенична)' },
  '500|2S3 SP': { sidc: '10031500331109030000', label: 'САУ 2С3 «Акація» (152-мм, гусенична)' },
  '500|2S5': { sidc: '10031500331109030000', label: 'САУ 2С5 «Гіацинт-С» (152-мм, гусенична)' },
  '500|BMP-1KSH': { sidc: '10031500331201020000', label: 'БМП-1КШ (КШМ на базі БМП)' },
  '500|BMP-2': { sidc: '10031500331201010000', label: 'БМП-2 (бойова машина піхоти)' },
  '500|BMP-2K': { sidc: '10031500331201020000', label: 'БМП-2К (командирська БМП)' },
  '500|BRM-1K': { sidc: '10031500331201010000', label: 'БРМ-1К (бойова розвідувальна машина)' },
  '500|IMR-2': { sidc: '10031500331312000000', label: 'ІМР-2 (інженерна машина розгородження)' },
  '500|IMR-2M': { sidc: '10031500331312000000', label: 'ІМР-2М (інженерна машина розгородження)' },
  '500|KMT-5M': { sidc: '10031500331309020000', label: 'КМТ-5М (танковий мінний трал)' },
  '500|MTU72': { sidc: '10031500331301000000', label: 'МТУ-72 (танковий мостоукладач)' },
  '500|T-80': { sidc: '10031500331202030000', label: 'Танк Т-80 (основний/важкий)' },
  '500|UR-77 MTLB': { sidc: '10031500331309020000', label: 'УР-77 «Метеорит» (установка розмінування)' },
  '600|GMZ-3': { sidc: '10031500331310020000', label: 'ГМЗ-3 (гусеничний мінний загороджувач)' },

  // ===== PLATCLASS 700: UAVs / Drones / Helicopters =====
  '700|BPLA DJI AT-4': { sidc: '10030100001104000100', label: 'Ударний коптер DJI (VT-UAV, Attack)' },
  '700|BPLA kopter DJI': { sidc: '10030100001104001400', label: 'Розвід. коптер DJI (VT-UAV, Recon)' },
  '700|BPLA leleka': { sidc: '10030100001103001400', label: 'БпЛА «Лелека-100» (літаковий, Recon)' },
  '700|MI-8MT': { sidc: '10030100001102000700', label: 'Вертоліт Мі-8МТ (транспортно-бойовий)' },

  // ===== PLATCLASS 830: Aggregated Tactical Units (by exact UNITTYPE) =====
  '830|1 PKSHR 15 PRYKZ': { sidc: '10031000161211020000', label: 'Механізований батальйон / ПКШР' },
  '830|1 MOTO RIFLE BN RED': { sidc: '10031000161211040000', label: 'Мотострілецький батальйон' },
  '830|1 MOTO RIFLE CO': { sidc: '10031000151211040000', label: 'Мотострілецька рота' },
  '830|2 MOTO RIFLE CO': { sidc: '10031000151211040000', label: 'Мотострілецька рота' },
  '830|1 MOTO RIFLE PL': { sidc: '10031000141211040000', label: 'Мотострілецький взвод' },
  '830|2 MOTO RIFLE PL': { sidc: '10031000141211040000', label: 'Мотострілецький взвод' },
  '830|3 MOTO RIFLE PL': { sidc: '10031000141211040000', label: 'Мотострілецький взвод' },
  '830|1 MOTO RIFLE SEC': { sidc: '10031000121211040000', label: 'Мотострілецьке відділення' },
  '830|2 MOTO RIFLE SEC': { sidc: '10031000121211040000', label: 'Мотострілецьке відділення' },
  '830|3 MOTO RIFLE SEC': { sidc: '10031000121211040000', label: 'Мотострілецьке відділення' },

  '830|1 MECH CO': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|2 MECH CO': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|3 MECH CO': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|1 MECH PL': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|2 MECH PL': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|3 MECH PL': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|1 MECH SEC': { sidc: '10031000121211020000', label: 'Механізоване відділення' },
  '830|2 MECH SEC': { sidc: '10031000121211020000', label: 'Механізоване відділення' },
  '830|3 MECH SEC': { sidc: '10031000121211020000', label: 'Механізоване відділення' },

  '830|ARM PL': { sidc: '10031000141205000000', label: 'Танковий взвод' },
  '830|1 ARTY BTRY RED': { sidc: '10031000151303010000', label: 'Самохідна артилерійська батарея' },
  '830|MORT BTR': { sidc: '10031000151308000000', label: 'Мінометна батарея' },
  '830|1 MORT PL BLUE': { sidc: '10031000141308000000', label: 'Мінометний взвод' },
  '830|2 MORT PL BLUE': { sidc: '10031000141308000000', label: 'Мінометний взвод' },
  '830|3 MTR PLT RED': { sidc: '10031000141308000000', label: 'Мінометний взвод' },

  '830|UAV PL': { sidc: '10031000141220000000', label: 'Взвод БпЛА (верт. зльоту / мультиротор)' },
  '830|RECCE UAV SEC': { sidc: '10031000121220000000', label: 'Відділення розвід. БпЛА' },
  '830|1 UDAR UAV SEC': { sidc: '10031000121220000000', label: 'Відділення ударних БпЛА' },
  '830|2 UDAR UAV SEC': { sidc: '10031000121220000000', label: 'Відділення ударних БпЛА' },
  '830|3 UDAR UAV SEC': { sidc: '10031000121220000000', label: 'Відділення ударних БпЛА' },

  '830|ADA PL': { sidc: '10031000141301000000', label: 'Зенітний ракетно-артилерійський взвод ППО' },
  '830|1 ADA SEC': { sidc: '10031000121301000000', label: 'Відділення ППО' },
  '830|2 ADA SEC': { sidc: '10031000121301000000', label: 'Відділення ППО' },
  '830|3 ADA SEC': { sidc: '10031000121301000000', label: 'Відділення ППО' },

  '830|AT PL': { sidc: '10031000141204000000', label: 'Протитанковий взвод' },
  '830|AGS-17 PL BLUE': { sidc: '10031000141299000000', label: 'Гранатометний взвод (АГС-17)' },
  '830|AGS-17 SEC RED': { sidc: '10031000121299000000', label: 'Гранатометне відділення (АГС-17)' },
  '830|PKM PL BLUE': { sidc: '10031000141298000000', label: 'Кулеметний взвод (ПКМ)' },

  '830|SN PL': { sidc: '10031000141215000000', label: 'Снайперський взвод' },
  '830|1 SN SEC BLUE': { sidc: '10031000121215000000', label: 'Снайперське відділення' },
  '830|2 SN SEC BLUE': { sidc: '10031000121215000000', label: 'Снайперське відділення' },
  '830|3 SN SEC BLUE': { sidc: '10031000121215000000', label: 'Снайперське відділення' },

  '830|RECCE PL': { sidc: '10031000141213000000', label: 'Розвідувальний взвод' },
  '830|ENG PL': { sidc: '10031000141407000000', label: 'Інженерно-саперний взвод' },
  '830|SIG PL': { sidc: '10031000141110000000', label: 'Взвод зв\'язку' },
  '830|MED SQD': { sidc: '10031000121613000000', label: 'Медичне відділення' },

  '830|SPT CO': { sidc: '10031000151634000000', label: 'Рота матеріального забезпечення' },
  '830|FS CO': { sidc: '10031000151606000000', label: 'Рота тилового / вогневого забезпечення (CSS)' },
  '830|FS PLT RED': { sidc: '10031000141606000000', label: 'Взвод забезпечення (CSS)' },
  '830|1 AN SEC BLUE': { sidc: '10031000121604000000', label: 'Відділення боєприпасів (Class V)' },
  '830|1 GA SEC BLUE': { sidc: '10031000121606000000', label: 'Відділення тилового забезпечення (CSS)' },

  '830|HQ CO RED': { sidc: '10031002151211040000', label: 'Штаб / управління роти' },
  '830|HQ PLT RED': { sidc: '10031002141308000000', label: 'Взвод управління (мінометний)' },
  '830|HQ BN RED': { sidc: '10031002161211020000', label: 'Штаб механізованого батальйону' },
  '830|HQ ARTY PLT RED': { sidc: '10031002141303010000', label: 'Взвод управління артилерії' },
  '830|HQ CSS PLT RED': { sidc: '10031002141606000000', label: 'Взвод управління забезпечення' },
  '830|CC PLT RED': { sidc: '10031002141110000000', label: 'Взвод управління та зв\'язку' },
  '830|CSS CO RED': { sidc: '10031000151606000000', label: 'Рота матеріально-технічного забезпечення (CSS)' },

  // Additional battalion-level aggregated units
  '830|1 MECH BN BLUE': { sidc: '10031000161211020000', label: 'Механізований батальйон' },
  '830|1 MECH BN RED': { sidc: '10031000161211020000', label: 'Механізований батальйон' },
  '830|2 MECH BN RED': { sidc: '10031000161211020000', label: 'Механізований батальйон' },
  '830|01 MECH CO RED': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|02 MECH CO RED': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|03 MECH CO RED': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|1 MECH CO BLUE': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|2 MECH CO BLUE': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|3 MECH CO BLUE': { sidc: '10031000151211020000', label: 'Механізована рота' },
  '830|1 MECH PL BLUE': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|2 MECH PL BLUE': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|3 MECH PL BLUE': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|1 MECH PLT RED': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|2 MECH PLT RED': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|3 MECH PLT RED': { sidc: '10031000141211020000', label: 'Механізований взвод' },
  '830|1 MECH SEC BLUE': { sidc: '10031000121211020000', label: 'Механізоване відділення' },
  '830|2 MECH SEC BLUE': { sidc: '10031000121211020000', label: 'Механізоване відділення' },
  '830|3 MECH SEC BLUE': { sidc: '10031000121211020000', label: 'Механізоване відділення' },
  '830|1 MECH SQD RED': { sidc: '10031000121211020000', label: 'Механізоване відділення' },
  '830|2 MECH SQD RED': { sidc: '10031000121211020000', label: 'Механізоване відділення' },
  '830|3 MECH SQD RED': { sidc: '10031000121211020000', label: 'Механізоване відділення' },
  '830|1 ARTY PLT RED': { sidc: '10031000141303010000', label: 'Самохідний артилерійський взвод' },
  '830|2 ARTY PLT RED': { sidc: '10031000141303010000', label: 'Самохідний артилерійський взвод' },
  '830|1 MORT BTR BLUE': { sidc: '10031000151308000000', label: 'Мінометна батарея' },
  '830|1 ENG PL BLUE': { sidc: '10031000141407000000', label: 'Інженерно-саперний взвод' },
  '830|1 FS CO': { sidc: '10031000151606000000', label: 'Рота забезпечення (FS)' },
  '830|1 SPT CO BLUE': { sidc: '10031000151634000000', label: 'Рота матеріального забезпечення' },
  '830|1 IGLA PL BLUE': { sidc: '10031000141301000000', label: 'Зенітний ракетний взвод ППО (ПЗРК)' },
  '830|1 IGLA SEC BLUE': { sidc: '10031000121301000000', label: 'Відділення ППО (ПЗРК)' },
  '830|2 IGLA SEC BLUE': { sidc: '10031000121301000000', label: 'Відділення ППО (ПЗРК)' },
  '830|3 IGLA SEC BLUE': { sidc: '10031000121301000000', label: 'Відділення ППО (ПЗРК)' },
  '830|1 MED SQD': { sidc: '10031000121613000000', label: 'Медичне відділення' },
  '830|MED PLT RED': { sidc: '10031000141613000000', label: 'Медичний взвод' },
  '830|1 PKM PL BLUE': { sidc: '10031000141298000000', label: 'Кулеметний взвод (ПКМ)' },
  '830|HCB-12.7 SEC RED': { sidc: '10031000121298000000', label: 'Кулеметне відділення (НСВ-12.7)' },
  '830|1 RECCE PL BLUE': { sidc: '10031000141213000000', label: 'Розвідувальний взвод' },
  '830|RECCE PLT RED': { sidc: '10031000141213000000', label: 'Розвідувальний взвод' },
  '830|1 SIG PL BLUE': { sidc: '10031000141110000000', label: 'Взвод зв\'язку' },
  '830|1 SN PL BLUE': { sidc: '10031000141215000000', label: 'Снайперський взвод' },
  '830|SNIPER PLT RED': { sidc: '10031000141215000000', label: 'Снайперський взвод' },
  '830|SNIPER SEC RED': { sidc: '10031000121215000000', label: 'Снайперське відділення' },
  '830|PTRK 9P148 PLT RED': { sidc: '10031000141204000000', label: 'Протитанковий взвод (9П148)' },
  '830|PTRK METIS SEC RED': { sidc: '10031000121204000000', label: 'Протитанкове відділення (ПТРК Метис)' },
};

// Heuristic fallback for unseen JCATS unit types in future exercises
function heuristicMatch(entity) {
  const uTxt = (entity.unitType || '').toUpperCase();
  const txt = `${uTxt} ${entity.symbol || ''}`.toUpperCase();
  const p = entity.platClass;

  if (p === 830) {
    // Detect echelon (prefer unitType over symbol path)
    const echSrc = /\b(BDE|BRG|BRIGADE|BN|BAT|BATTALION|PRYKZ|CO|COY|BTRY|BTR|COMPANY|PL|PLT|PLATOON|SEC|SQD|SQUAD|SECTION)\b/.test(uTxt)
      ? uTxt
      : txt;
    let ech = '00';
    if (/\b(BDE|BRG|BRIGADE)\b/.test(echSrc)) ech = '18';
    else if (/\b(BN|BAT|BATTALION|PRYKZ)\b/.test(echSrc)) ech = '16';
    else if (/\b(CO|COY|BTRY|BTR|COMPANY)\b/.test(echSrc)) ech = '15';
    else if (/\b(PL|PLT|PLATOON)\b/.test(echSrc)) ech = '14';
    else if (/\b(SEC|SQD|SQUAD|SECTION)\b/.test(echSrc)) ech = '12';
    const hq = /\bHQ\b|C\+C|\bCC\b/.test(txt) ? '2' : '0';

    let ent = '121100';
    let lbl = 'Піхотний підрозділ (авто)';
    if (/UAV|BPLA|DRONE/.test(txt)) { ent = '122000'; lbl = 'Підрозділ БпЛА (авто)'; }
    else if (/SNIP|\bSN\b/.test(txt)) { ent = '121500'; lbl = 'Снайперський підрозділ (авто)'; }
    else if (/\bPKM\b|\bNSV\b|HCB-12|\bMG\b/.test(txt)) { ent = '129800'; lbl = 'Кулеметний підрозділ (авто)'; }
    else if (/\bAGS\b/.test(txt)) { ent = '129900'; lbl = 'Гранатометний підрозділ (авто)'; }
    else if (/PTRK|\bAT\b|ANTI/.test(txt)) { ent = '120400'; lbl = 'Протитанковий підрозділ (авто)'; }
    else if (/TANK|ARM|ARMOR/.test(txt)) { ent = '120500'; lbl = 'Танковий підрозділ (авто)'; }
    else if (/ARTY|\bFA\b|HOW/.test(txt)) {
      ent = /\bSP\b/.test(txt) ? '130301' : '130300';
      lbl = 'Артилерійський підрозділ (авто)';
    }
    else if (/MORT|MTR/.test(txt)) { ent = '130800'; lbl = 'Мінометний підрозділ (авто)'; }
    else if (/ADA|SAM|IGLA|\bAA\b/.test(txt)) { ent = '130100'; lbl = 'Підрозділ ППО (авто)'; }
    else if (/REC|SCOUT/.test(txt)) { ent = '121300'; lbl = 'Розвідувальний підрозділ (авто)'; }
    else if (/ENG|SAP/.test(txt)) { ent = '140700'; lbl = 'Інженерний підрозділ (авто)'; }
    else if (/SIG|\bCC\b/.test(txt)) { ent = '111000'; lbl = 'Підрозділ зв\'язку (авто)'; }
    else if (/MED/.test(txt)) { ent = '161300'; lbl = 'Медичний підрозділ (авто)'; }
    else if (/SPT|SUP|CSS|LOG|\bFS\b/.test(txt)) { ent = '160600'; lbl = 'Підрозділ забезпечення (авто)'; }
    else if (/MECH/.test(txt)) { ent = '121102'; lbl = 'Механізований підрозділ (авто)'; }
    else if (/MOTO/.test(txt)) { ent = '121104'; lbl = 'Моторизований підрозділ (авто)'; }

    return { sidc: `1003100${hq}${ech}${ent}0000`, label: lbl, source: 'fallback' };
  }

  if (p === 700) {
    if (/MI-8|MI-24|MI-28|KA-52|UH-60|AH-64|HELI|CHOPPER/.test(txt)) {
      return { sidc: '10030100001102000700', label: 'Вертоліт (авто)', source: 'fallback' };
    }
    const isCopter = /KOPTER|COPTER|DJI|MAVIC|FPV|VTOL/.test(txt);
    return {
      sidc: isCopter ? '10030100001104000000' : '10030100001103000000',
      label: isCopter ? 'Коптер / VT-UAV (авто)' : 'БпЛА літакового типу (авто)',
      source: 'fallback',
    };
  }
  if (/UAV|BPLA|DJI|DRONE|KOPTER|MAVIC|FPV/.test(txt)) {
    const isCopter = /KOPTER|COPTER|DJI|MAVIC|FPV|VTOL/.test(txt);
    return {
      sidc: isCopter ? '10030100001104000000' : '10030100001103000000',
      label: isCopter ? 'Коптер / VT-UAV (авто)' : 'БпЛА літакового типу (авто)',
      source: 'fallback',
    };
  }
  if (p === 800) return { sidc: '10030100001101000000', label: 'Літак (авто)', source: 'fallback' };
  if (p === 500 || p === 600) {
    if (/T-64|T-72|T-80|T-90|TANK|LEOPARD|ABRAMS/.test(txt)) {
      return { sidc: '10031500331202030000', label: 'Танк (авто)', source: 'fallback' };
    }
    if (/GMZ|MINELAY/.test(txt)) {
      return { sidc: '10031500331310020000', label: 'Мінний загороджувач (авто)', source: 'fallback' };
    }
    if (/UR-77|KMT|MINE CLEAR/.test(txt)) {
      return { sidc: '10031500331309020000', label: 'Машина розмінування (авто)', source: 'fallback' };
    }
    if (/MTU|BRIDGE/.test(txt)) {
      return { sidc: '10031500331301000000', label: 'Мостоукладач (авто)', source: 'fallback' };
    }
    if (/IMR|BAT-2/.test(txt)) {
      return { sidc: '10031500331312000000', label: 'Інженерна машина (авто)', source: 'fallback' };
    }
    if (/BMP|BMD|BRM|BRADLEY|CV90/.test(txt)) {
      return { sidc: '10031500331201010000', label: 'БМП / БРМ (авто)', source: 'fallback' };
    }
    if (/2S1|2S3|2S5|2S19|M109|KRAB|PALADIN|\bSP\b/.test(txt)) {
      return { sidc: '10031500331109030000', label: 'САУ (авто)', source: 'fallback' };
    }
    return { sidc: '10031500331201010000', label: 'Гусенична ББМ (авто)', source: 'fallback' };
  }
  if (p === 310 || p === 300) {
    if (/BM-21|GRAD|MLRS|HIMARS|URAGAN|SMERCH/.test(txt)) return { sidc: '10031500321116020000', label: 'РСЗВ (авто)', source: 'fallback' };
    if (/9P148|ATGM/.test(txt)) return { sidc: '10031500321112020000', label: 'Самохідний ПТРК (авто)', source: 'fallback' };
    if (/R-149|KSHM/.test(txt)) return { sidc: '10031500321201020000', label: 'КШМ (авто)', source: 'fallback' };
    if (/PZM|DIGGER|EXCAV/.test(txt)) return { sidc: '10031500321308010000', label: 'Землерийна машина (авто)', source: 'fallback' };
    if (/MTO|TRM|RECOV/.test(txt)) return { sidc: '10031500321412000000', label: 'Ремонтна машина (авто)', source: 'fallback' };
    if (/BTR|STRYKER|M113|MTLB/.test(txt)) return { sidc: '10031500321201030000', label: 'БТР (авто)', source: 'fallback' };
    if (/FUEL|POL|AC-/.test(txt)) return { sidc: '10031500321409000000', label: 'Паливозаправник (авто)', source: 'fallback' };
    if (/PICKUP/.test(txt)) return { sidc: '10031500001602010000', label: 'Пікап (авто)', source: 'fallback' };
    return { sidc: '10031500321408000000', label: 'Колісна техніка (авто)', source: 'fallback' };
  }
  if (p === 400) {
    if (/SNIP|SVD/.test(txt)) return { sidc: '10032700001102090000', label: 'Снайпер (авто)', source: 'fallback' };
    if (/NSV|12\.7|DSHK|KORD|M2HB/.test(txt)) return { sidc: '10032700001103080000', label: 'Важкий кулемет (авто)', source: 'fallback' };
    if (/MTR|MORTAR|2S12|2B14/.test(txt)) return { sidc: '10031500001114020000', label: 'Міномет (авто)', source: 'fallback' };
    if (/RPG|ATGM|JAVELIN|STUGNA|METIS|KORNET/.test(txt)) return { sidc: '10032700001103160000', label: 'ПТ засіб (авто)', source: 'fallback' };
    return { sidc: '10032700001101010000', label: 'Піхотинець (авто)', source: 'fallback' };
  }
  if (p === 900) return { sidc: '10033000001200000000', label: 'Надводний корабель (авто)', source: 'fallback' };
  if (p === 910) return { sidc: '10033500001100000000', label: 'Підводний човен (авто)', source: 'fallback' };

  return { sidc: '10031000000000000000', label: 'Невизначений об\'єкт (потребує мапінгу)', source: 'fallback' };
}

/**
 * Create a mapping resolver combining custom user overrides -> exact DELTA table -> heuristics.
 */
export function createMappingResolver(customMappings = {}, { exerciseType = 'auto' } = {}) {
  return function resolveMapping(entity) {
    const fullKey = entity.mappingKey; // "PLATCLASS|UNITTYPE|SYMBOL"
    const shortKey = `${entity.platClass}|${entity.unitType}`;

    if (customMappings[fullKey]?.sidc) {
      return {
        sidc: customMappings[fullKey].sidc,
        label: customMappings[fullKey].label || entity.unitType,
        platformType: customMappings[fullKey].platformType || '',
        source: 'custom',
      };
    }
    if (customMappings[shortKey]?.sidc) {
      return {
        sidc: customMappings[shortKey].sidc,
        label: customMappings[shortKey].label || entity.unitType,
        platformType: customMappings[shortKey].platformType || '',
        source: 'custom',
      };
    }
    if (EXACT_MAPPINGS[fullKey]) {
      return { ...EXACT_MAPPINGS[fullKey], platformType: '', source: 'default' };
    }
    if (EXACT_MAPPINGS[shortKey]) {
      return { ...EXACT_MAPPINGS[shortKey], platformType: '', source: 'default' };
    }
    const border = classifyBorderUnit(entity, exerciseType);
    if (border) {
      return { sidc: border.sidc, label: border.label, platformType: '', source: 'default' };
    }
    return { ...heuristicMatch(entity), platformType: '' };
  };
}
