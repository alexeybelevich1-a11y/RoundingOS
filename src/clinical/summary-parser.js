/**
 * RoundingOS — patient summary parser.
 * Turns a typed or pasted summary ("Room 415B, 72 year old man, DNR DNI, allergic to penicillin,
 * admitted for septic pneumonia…") into patient form fields. Used by the patient form's
 * "Paste a summary to fill the fields" box. Pure text in, fields out: no DOM, no network.
 *
 * Moved here unchanged from the former src/speech/speech.js when voice input was removed
 * (formatMedicalDictation → normalize, parsePatientFormDictation → parse); the clean-up still
 * expands spoken-style shorthand ("3 point 4", "120 over 80"), which also appears in pasted text.
 */
const SummaryParser = (() => {
  'use strict';

  const MEDICAL_PHONETIC_FIXES = [
    // Commonly misheard inpatient diagnoses, syndromes & microbiology
    [/\b(euro|your oh|you row)\s*sepsis\b/gi, 'urosepsis'],
    [/\bhigh\s*po\s*na\s*tre?mia\b|\bhigh pole tree mia\b|\bhyponatria\b/gi, 'hyponatremia'],
    [/\bhigh\s*per\s*na\s*tre?mia\b/gi, 'hypernatremia'],
    [/\bhigh\s*per\s*ka\s*le?mia\b|\bhyper kalemia\b/gi, 'hyperkalemia'],
    [/\bhigh\s*po\s*ka\s*le?mia\b|\bhypo kalemia\b/gi, 'hypokalemia'],
    [/\bhigh\s*per\s*cal\s*ce?mia\b/gi, 'hypercalcemia'],
    [/\bhigh\s*po\s*cal\s*ce?mia\b/gi, 'hypocalcemia'],
    [/\bhigh\s*po\s*mag\s*ne\s*semia\b/gi, 'hypomagnesemia'],
    [/\bhigh\s*po\s*phos\s*pha\s*temia\b/gi, 'hypophosphatemia'],
    [/\bluke\s*oh\s*cy\s*to\s*sis\b|\blucas cytosis\b/gi, 'leukocytosis'],
    [/\bluke\s*oh\s*penia\b/gi, 'leukopenia'],
    [/\bthrombo\s*cyto\s*penia\b/gi, 'thrombocytopenia'],
    [/\bthrombo\s*cyto\s*sis\b/gi, 'thrombocytosis'],
    [/\bpan\s*cyto\s*penia\b/gi, 'pancytopenia'],
    [/\bneutro\s*penia\b|\bnew tro penia\b/gi, 'neutropenia'],
    [/\bmelinda\b(?=\s+(?:stool|bleed|gi|ugib|hgb|hemoglobin|overnight|and|or))/gi, 'melena'],
    [/\bhemato\s*chezia\b|\bhema to keys ya\b/gi, 'hematochezia'],
    [/\bhema\s*temesis\b|\bhemat emesis\b/gi, 'hematemesis'],
    [/\bhema\s*turia\b|\bhema to ria\b/gi, 'hematuria'],
    [/\bdis\s*pnea\b|\bdisp near\b/gi, 'dyspnea'],
    [/\bortho\s*pnea\b/gi, 'orthopnea'],
    [/\btacky\s*cardia\b|\btachy cardia\b/gi, 'tachycardia'],
    [/\btacky\s*pnea\b|\btachy pnea\b/gi, 'tachypnea'],
    [/\bbrady\s*cardia\b/gi, 'bradycardia'],
    [/\ba[\s-]?fib\b|\baesthetic fib\b|\b8 fib\b|\ba fib\b/gi, 'AFib'],
    [/\ba[\s-]?fib\s+with\s+r\s*v\s*r\b/gi, 'AFib with RVR'],
    [/\ba[\s-]?flutter\b|\batrial flatter\b/gi, 'atrial flutter'],
    [/\bn[\s-]?stemi\b|\ben stemmy\b|\bin stemmy\b|\bend stemmy\b/gi, 'NSTEMI'],
    [/\bstemmy\b/gi, 'STEMI'],
    [/\bs\s*v\s*t\b/gi, 'SVT'],
    [/\bv[\s-]?tach\b|\bvee tack\b/gi, 'VTach'],
    [/\bh\s*f\s*ref\b|\bhef ref\b|\bhf ref\b|\bhave ref\b/gi, 'HFrEF'],
    [/\bh\s*f\s*pef\b|\bhef pef\b|\bhf pef\b|\bhave pef\b/gi, 'HFpEF'],
    [/\ba\s*d\s*h\s*f\b/gi, 'ADHF'],
    [/\bc\s*h\s*f\b/gi, 'CHF'],
    [/\bc\s*a\s*d\b/gi, 'CAD'],
    [/\bc\s*o\s*p\s*d\b/gi, 'COPD'],
    [/\bo\s*s\s*a\b/gi, 'OSA'],
    [/\bi\s*l\s*d\b/gi, 'ILD'],
    [/\ba\s*r\s*d\s*s\b/gi, 'ARDS'],
    [/\bd\s*k\s*a\b/gi, 'DKA'],
    [/\bh\s*h\s*s\b/gi, 'HHS'],
    [/\ba\s*k\s*i\b/gi, 'AKI'],
    [/\bc\s*k\s*d\b/gi, 'CKD'],
    [/\be\s*s\s*r\s*d\b/gi, 'ESRD'],
    [/\bu\s*t\s*i\b/gi, 'UTI'],
    [/\bs\s*b\s*p\b/gi, 'SBP'],
    [/\bs\s*b\s*o\b/gi, 'SBO'],
    [/\bu\s*g\s*i\s*b\b/gi, 'UGIB'],
    [/\bl\s*g\s*i\s*b\b/gi, 'LGIB'],
    [/\bg\s*e\s*r\s*d\b/gi, 'GERD'],
    [/\bp\s*u\s*d\b/gi, 'PUD'],
    [/\bi\s*c\s*h\b/gi, 'ICH'],
    [/\bs\s*d\s*h\b/gi, 'SDH'],
    [/\bs\s*a\s*h\b/gi, 'SAH'],
    [/\bt\s*i\s*a\b/gi, 'TIA'],
    [/\bc\s*v\s*a\b/gi, 'CVA'],
    [/\bd\s*v\s*t\b/gi, 'DVT'],
    [/\bv\s*t\s*e\b/gi, 'VTE'],
    [/\bd\s*i\s*c\b/gi, 'DIC'],
    [/\bs\s*i\s*a\s*d\s*h\b/gi, 'SIADH'],
    [/\bc\s*i\s*w\s*a\b|\bsee wa\b|\bsea wa\b/gi, 'CIWA'],
    [/\bb\s*p\s*h\b/gi, 'BPH'],
    [/\bpie\s*low\s*nephritis\b|\bpile oh nephritis\b/gi, 'pyelonephritis'],
    [/\bnew\s*monya\b|\bnew\s*monia\b/gi, 'pneumonia'],
    [/\bnew\s*mo\s*thorax\b|\bpneumo thorax\b/gi, 'pneumothorax'],
    [/\bnew\s*mo\s*nitis\b/gi, 'pneumonitis'],
    [/\bplural\s+effusion\b|\bpleural\s+infusion\b/gi, 'pleural effusion'],
    [/\bemp\s*eye\s*ema\b|\bempy\s*ema\b/gi, 'empyema'],
    [/\bbronchi\s*ectasis\b/gi, 'bronchiectasis'],
    [/\bcell\s*you\s*litis\b|\bsell you litis\b/gi, 'cellulitis'],
    [/\bback\s*ter\s*emia\b/gi, 'bacteremia'],
    [/\bfung\s*emia\b/gi, 'fungemia'],
    [/\bendo\s*carditis\b/gi, 'endocarditis'],
    [/\bperi\s*carditis\b/gi, 'pericarditis'],
    [/\bmyo\s*carditis\b/gi, 'myocarditis'],
    [/\bmen\s*in\s*gitis\b/gi, 'meningitis'],
    [/\bcoal\s*an\s*gitis\b|\bcholan\s*gitis\b/gi, 'cholangitis'],
    [/\bchole\s*cystitis\b|\bcoal e cystitis\b/gi, 'cholecystitis'],
    [/\bpan\s*crea\s*titis\b/gi, 'pancreatitis'],
    [/\bdiver\s*ticulitis\b/gi, 'diverticulitis'],
    [/\bappen\s*dicitis\b/gi, 'appendicitis'],
    [/\bperi\s*tonitis\b/gi, 'peritonitis'],
    [/\bsir\s*oh\s*sis\b|\bzero sis\b/gi, 'cirrhosis'],
    [/\ba\s*side\s*ease\b|\bass\s*sight\s*ease\b|\ba\s*sights\b/gi, 'ascites'],
    [/\bvery\s*seas\b|\bvar\s*ices\b/gi, 'varices'],
    [/\beye\s*lee\s*us\b|\bill\s*e\s*us\b/gi, 'ileus'],
    [/\bgastro\s*paresis\b/gi, 'gastroparesis'],
    [/\bhydro\s*nephrosis\b/gi, 'hydronephrosis'],
    [/\bnephro\s*lithiasis\b/gi, 'nephrolithiasis'],
    [/\bglom\s*erulo\s*nephritis\b/gi, 'glomerulonephritis'],
    [/\brhabdo\s*myolysis\b|\brabdo\b/gi, 'rhabdomyolysis'],
    [/\bc\s*diff\b|\bsea diff\b|\bsee diff\b/gi, 'C. diff'],
    [/\bmer\s*sa\b|\bmarissa\b(?=\s+(?:nares|pneumonia|coverage|positive|negative|abscess|cellulitis|bacteremia))/gi, 'MRSA'],
    [/\bm\s*s\s*s\s*a\b/gi, 'MSSA'],
    [/\bv\s*r\s*e\b/gi, 'VRE'],
    [/\be\s*s\s*b\s*l\b/gi, 'ESBL'],
    [/\bsue\s*do\s*monas\b|\bpseudo\s*monas\b/gi, 'Pseudomonas'],
    [/\bkleb\s*siella\b/gi, 'Klebsiella'],
    [/\bstrep\s*to\s*coccus\b/gi, 'Streptococcus'],
    [/\bstaph\s+aureus\b|\bstaff\s+aureus\b/gi, 'Staph aureus'],
    [/\bpara\s*centesis\b/gi, 'paracentesis'],
    [/\bthora\s*centesis\b/gi, 'thoracentesis'],
    [/\bsin\s*co\s*pee\b|\bsync copy\b/gi, 'syncope'],
    [/\bosteo\s*myelitis\b/gi, 'osteomyelitis'],
    [/\bencephalo\s*pathy\b/gi, 'encephalopathy'],
    [/\bhemo\s*ptysis\b/gi, 'hemoptysis'],
    [/\bdis\s*phagia\b/gi, 'dysphagia'],
    [/\bhemo\s*lysis\b/gi, 'hemolysis'],
    [/\bcoag\s*ulo\s*pathy\b/gi, 'coagulopathy'],
    [/\bvascu\s*litis\b/gi, 'vasculitis'],
    [/\bpseudo\s*gout\b/gi, 'pseudogout'],
    [/\bmyx\s*edema\b/gi, 'myxedema'],
    [/\bthyro\s*toxicosis\b/gi, 'thyrotoxicosis'],
    [/\bmya\s*sthenia\b/gi, 'myasthenia'],
    [/\bdecubitus\b|\bde\s*cubitus\b/gi, 'decubitus'],

    // Commonly misheard hospitalist antibiotics & antivirals
    [/\b(ceph\s*a\s*peem|ceph\s*a\s*beam|sepia\s*meme|seph\s*a\s*beam|cef\s*a\s*pime|cefepeme|cephapime)\b/gi, 'cefepime'],
    [/\b(ceph\s*try\s*axon|sef\s*try\s*axon|cef\s*tri\s*axone|ceftriaxon|rocephin)\b/gi, 'ceftriaxone'],
    [/\b(ceph\s*a\s*zolin|sef\s*a\s*zolin|ancef)\b/gi, 'cefazolin'],
    [/\b(ceph\s*a\s*lexin|keflex)\b/gi, 'cephalexin'],
    [/\b(cef\s*dinir|omnicef)\b/gi, 'cefdinir'],
    [/\b(cef\s*podoxime)\b/gi, 'cefpodoxime'],
    [/\b(pipe\s*a\s*ceiling|pip\s*tazo|pip[\s-]?tazo|zo\s*sin|zosyn)\b/gi, 'piperacillin-tazobactam'],
    [/\b(amp\s*sulbactam|una\s*sin|unasyn)\b/gi, 'ampicillin-sulbactam'],
    [/\b(amox\s*clav|aug\s*mentin|augmentin)\b/gi, 'amoxicillin-clavulanate'],
    [/\b(vanko\s*mycin|banco\s*mycin|vanco)\b/gi, 'vancomycin'],
    [/\b(dapto\s*mycin|dapto)\b/gi, 'daptomycin'],
    [/\b(line\s*zolid|zyvox)\b/gi, 'linezolid'],
    [/\b(clinda\s*mycin|clinda)\b/gi, 'clindamycin'],
    [/\b(mero\s*penem|mirror\s*penem|merrem)\b/gi, 'meropenem'],
    [/\b(erta\s*penem|invanz)\b/gi, 'ertapenem'],
    [/\b(metro\s*nidazole|flagyl)\b/gi, 'metronidazole'],
    [/\b(a\s*zithro\s*mycin|z[\s-]?pack)\b/gi, 'azithromycin'],
    [/\b(doxy\s*cycline|doxy)\b/gi, 'doxycycline'],
    [/\b(levo\s*floxacin|levaquin)\b/gi, 'levofloxacin'],
    [/\b(cipro\s*floxacin|cipro)\b/gi, 'ciprofloxacin'],
    [/\b(bactrim|tmp[\s-]?smx|trimethoprim\s+sulfa)\b/gi, 'TMP-SMX'],
    [/\b(nitro\s*furantoin|macrobid)\b/gi, 'nitrofurantoin'],
    [/\b(fidaxo\s*micin|dificid)\b/gi, 'fidaxomicin'],
    [/\b(mica\s*fungin)\b/gi, 'micafungin'],
    [/\b(flu\s*conazole|diflucan)\b/gi, 'fluconazole'],
    [/\b(a\s*cyclovir)\b/gi, 'acyclovir'],
    [/\b(osel\s*tamivir|tamiflu)\b/gi, 'oseltamivir'],

    // Cardiac, renal, pressors, anticoagulants & diuretics
    [/\b(for\s*oh\s*semide|furo\s*semide|lay\s*six|lasix)\b/gi, 'furosemide'],
    [/\b(bumex|bume\s*tanide)\b/gi, 'bumetanide'],
    [/\b(tor\s*semide)\b/gi, 'torsemide'],
    [/\b(meta\s*lo\s*zone|meto\s*lazone)\b/gi, 'metolazone'],
    [/\b(aceta\s*zolamide|diamox)\b/gi, 'acetazolamide'],
    [/\b(spiro\s*no\s*lactone)\b/gi, 'spironolactone'],
    [/\b(hydro\s*chloro\s*thiazide|h\s*c\s*t\s*z)\b/gi, 'HCTZ'],
    [/\b(chlor\s*thalidone)\b/gi, 'chlorthalidone'],
    [/\b(met\s*top\s*row\s*lol|meto\s*prolol|lopressor|toprol)\b/gi, 'metoprolol'],
    [/\b(car\s*vedilol|coreg)\b/gi, 'carvedilol'],
    [/\b(la\s*beta\s*lol|labetolol)\b/gi, 'labetalol'],
    [/\b(ni\s*cardi\s*pine|cardene)\b/gi, 'nicardipine'],
    [/\b(amlo\s*dipine|norvasc)\b/gi, 'amlodipine'],
    [/\b(hydra\s*lazine)\b/gi, 'hydralazine'],
    [/\b(dil\s*tia\s*zem|cardizem)\b/gi, 'diltiazem'],
    [/\b(amio\s*darone|amio)\b/gi, 'amiodarone'],
    [/\bdi\s*goxin\b|\bdig\b(?=\s+(?:level|toxicity|\d))/gi, 'digoxin'],
    [/\b(lisino\s*pril)\b/gi, 'lisinopril'],
    [/\b(lo\s*sartan)\b/gi, 'losartan'],
    [/\b(entresto|sacubitril\s+valsartan)\b/gi, 'sacubitril-valsartan'],
    [/\b(jardiance|empa\s*gliflozin)\b/gi, 'empagliflozin'],
    [/\b(farxiga|dapa\s*gliflozin)\b/gi, 'dapagliflozin'],
    [/\b(atorva\s*statin|lipitor)\b/gi, 'atorvastatin'],
    [/\b(rosuva\s*statin|crestor)\b/gi, 'rosuvastatin'],
    [/\b(a\s*pix\s*a\s*ban|eliquis|eli\s*quis)\b/gi, 'apixaban'],
    [/\b(riva\s*roxaban|xarelto)\b/gi, 'rivaroxaban'],
    [/\b(coumadin|war\s*farin)\b/gi, 'warfarin'],
    [/\b(in\s*ox\s*a\s*parent|enoxa\s*parin|love\s*knox|lovenox)\b/gi, 'enoxaparin'],
    [/\b(clopid\s*o\s*grel|plavix)\b/gi, 'clopidogrel'],
    [/\b(tica\s*grelor|brilinta)\b/gi, 'ticagrelor'],
    [/\b(tenecte\s*plase|t\s*n\s*k)\b/gi, 'tenecteplase'],
    [/\b(alte\s*plase|t\s*p\s*a)\b/gi, 'alteplase'],
    [/\b(levophed|nor\s*epinephrine)\b/gi, 'norepinephrine'],
    [/\b(vaso\s*pressin)\b/gi, 'vasopressin'],
    [/\b(phenyl\s*ephrine|neo\s*synephrine)\b/gi, 'phenylephrine'],
    [/\b(mido\s*drine)\b/gi, 'midodrine'],
    [/\b(fludro\s*cortisone)\b/gi, 'fludrocortisone'],
    [/\b(hydro\s*cortisone)\b/gi, 'hydrocortisone'],
    [/\b(solu[\s-]?medrol|methyl\s*prednisolone)\b/gi, 'methylprednisolone'],
    [/\b(dexa\s*methasone|decadron)\b/gi, 'dexamethasone'],

    // GI, endocrine, neuro, psych, resp & pain meds
    [/\b(panto\s*prazole|protonix)\b/gi, 'pantoprazole'],
    [/\b(famo\s*tidine|pepcid)\b/gi, 'famotidine'],
    [/\b(octreo\s*tide)\b/gi, 'octreotide'],
    [/\b(ondan\s*setron|zofran)\b/gi, 'ondansetron'],
    [/\b(meto\s*clopramide|reglan)\b/gi, 'metoclopramide'],
    [/\b(lactu\s*lose)\b/gi, 'lactulose'],
    [/\b(mira\s*lax|polyethylene\s+glycol)\b/gi, 'PEG (MiraLAX)'],
    [/\b(ri\s*faximin|xifaxan)\b/gi, 'rifaximin'],
    [/\b(halo\s*peridol|haldol)\b/gi, 'haloperidol'],
    [/\b(que\s*tiapine|seroquel)\b/gi, 'quetiapine'],
    [/\b(olan\s*zapine|zyprexa)\b/gi, 'olanzapine'],
    [/\b(lora\s*zepam|ativan)\b/gi, 'lorazepam'],
    [/\b(diaze\s*pam|valium)\b/gi, 'diazepam'],
    [/\b(pheno\s*barbital)\b/gi, 'phenobarbital'],
    [/\b(leve\s*tiracetam|keppra)\b/gi, 'levetiracetam'],
    [/\b(gaba\s*pentin)\b/gi, 'gabapentin'],
    [/\b(hydro\s*morphone|dilaudid)\b/gi, 'hydromorphone'],
    [/\b(aceta\s*minophen|tylenol)\b/gi, 'acetaminophen'],
    [/\b(keto\s*rolac|toradol)\b/gi, 'ketorolac'],
    [/\b(glar\s*gine|lantus)\b/gi, 'glargine'],
    [/\b(lis\s*pro|humalog)\b/gi, 'lispro'],
    [/\bnovolog\b|\bas\s*part\b(?=\s+(?:insulin|\d|units?|sliding|correction))/gi, 'aspart'],
    [/\b(duo\s*neb|duo\s*nebs)\b/gi, 'DuoNeb'],
    [/\b(al\s*buterol)\b/gi, 'albuterol'],
    [/\b(ipra\s*tropium)\b/gi, 'ipratropium'],
    [/\b(tiotropium|spiriva)\b/gi, 'tiotropium'],
    [/\b(tam\s*sulosin|flomax)\b/gi, 'tamsulosin'],
    [/\b(lo\s*kelma)\b/gi, 'SZC (Lokelma)'],
    [/\b(col\s*chicine)\b/gi, 'colchicine'],
    [/\b(allo\s*purinol)\b/gi, 'allopurinol'],
    [/\b(bupre\s*norphine|suboxone)\b/gi, 'buprenorphine'],
    [/\b(nal\s*trexone)\b/gi, 'naltrexone'],
    [/\b(thy\s*a\s*mine|thiamin)\b/gi, 'thiamine'],

    // Labs, imaging, respiratory, units & exam shorthand
    [/\bcreatine\b(?=\s+(?:\d|is|of|up|down|from|bumped|trending|normal|elevated|baseline))/gi, 'creatinine'],
    [/\bhigh\s+sensitivity\s+troponin\b/gi, 'hs-troponin'],
    [/\b(true\s*ponen|tro\s*ponin)\b/gi, 'troponin'],
    [/\b(pro\s*calcitonin|procal)\b/gi, 'procalcitonin'],
    [/\b(lack\s*date|lack\s*tate)\b/gi, 'lactate'],
    [/\b(buy\s*pap|bi\s*pap)\b/gi, 'BiPAP'],
    [/\b(see\s*pap|c\s*pap)\b/gi, 'CPAP'],
    [/\b(high\s*flow\s*nasal\s*cannula|h\s*f\s*n\s*c)\b/gi, 'HFNC'],
    [/\b(nasal\s*cannula)\b/gi, 'NC'],
    [/\b(non[\s-]?rebreather)\b/gi, 'NRB'],
    [/\b(room\s*air)\b/gi, 'RA'],
    [/\b(n\s*p\s*o)\b/gi, 'NPO'],
    [/\b(d\s*n\s*r\s*d\s*n\s*i|d\s*n\s*r\s+and\s+d\s*n\s*i)\b/gi, 'DNR/DNI'],
    [/\b(b\s*m\s*p)\b/gi, 'BMP'],
    [/\b(c\s*m\s*p)\b/gi, 'CMP'],
    [/\b(c\s*b\s*c)\b/gi, 'CBC'],
    [/\b(w\s*b\s*c)\b/gi, 'WBC'],
    [/\b(h\s*g\s*b|hemoglobin)\b/gi, 'Hgb'],
    [/\b(h\s*c\s*t|hematocrit)\b/gi, 'Hct'],
    [/\b(platelets?)\s+(?=\d)/gi, 'Plt '],
    [/\b(b\s*u\s*n)\b/gi, 'BUN'],
    [/\b(e\s*g\s*f\s*r)\b/gi, 'eGFR'],
    [/\b(i\s*n\s*r)\b/gi, 'INR'],
    [/\b(p\s*t\s*t)\b/gi, 'PTT'],
    [/\b(a\s*s\s*t)\b/gi, 'AST'],
    [/\b(a\s*l\s*t)\b/gi, 'ALT'],
    [/\b(alk\s*phos|alkaline\s+phosphatase)\b/gi, 'Alk Phos'],
    [/\b(total\s+bili(?:rubin)?)\b/gi, 'Tbili'],
    [/\b(h\s*b\s*a\s*1\s*c|a\s*1\s*c)\b/gi, 'A1c'],
    [/\b(c\s*r\s*p)\b/gi, 'CRP'],
    [/\b(e\s*s\s*r)\b/gi, 'ESR'],
    [/\b(t\s*s\s*h)\b/gi, 'TSH'],
    [/\b(l\s*d\s*h)\b/gi, 'LDH'],
    [/\b(b\s*h\s*b|beta[\s-]?hydroxybutyrate)\b/gi, 'BHB'],
    [/\b(v\s*b\s*g)\b/gi, 'VBG'],
    [/\b(a\s*b\s*g)\b/gi, 'ABG'],
    [/\b(b\s*n\s*p)\b/gi, 'BNP'],
    [/\b(c\s*x\s*r|chest\s*x[\s-]?ray)\b/gi, 'CXR'],
    [/\b(c\s*t\s*p\s*a)\b/gi, 'CTPA'],
    [/\b(c\s*t\s*a)\b/gi, 'CTA'],
    [/\b(k\s*u\s*b)\b/gi, 'KUB'],
    [/\b(t\s*t\s*e)\b/gi, 'TTE'],
    [/\b(t\s*e\s*e)\b/gi, 'TEE'],
    [/\b(e\s*k\s*g|e\s*c\s*g)\b/gi, 'ECG'],
    [/\b(e\s*g\s*d)\b/gi, 'EGD'],
    [/\b(e\s*r\s*c\s*p)\b/gi, 'ERCP'],
    [/\b(p\s*o\s*c\s*u\s*s)\b/gi, 'POCUS'],
    [/\b(p\s*i\s*c\s*c\s*line|pick\s*line)\b/gi, 'PICC line'],
    [/\b(alert\s+(?:and\s+)?oriented\s+(?:times|x)\s*4)\b/gi, 'A&Ox4'],
    [/\b(alert\s+(?:and\s+)?oriented\s+(?:times|x)\s*3)\b/gi, 'A&Ox3'],
    [/\b(no\s+acute\s+distress)\b/gi, 'NAD'],
    [/\b(normal\s+sinus\s+rhythm)\b/gi, 'NSR'],
    [/\b(c\s*t\s*a\s*b|clear\s+to\s+auscultation\s+bilaterally)\b/gi, 'CTAB'],
    [/\b(r\s*r\s*r|regular\s+rate\s+and\s+rhythm)\b/gi, 'RRR'],
    [/\b(n\s*t\s*n\s*d|non[\s-]?tender\s+non[\s-]?distended)\b/gi, 'NT/ND'],
    [/\b(costovertebral\s+angle\s+tenderness)\b/gi, 'CVA tenderness'],
    [/\b(work\s+of\s+breathing)\b/gi, 'WOB'],
    [/\b(head\s+of\s+bed)\b/gi, 'HOB'],
    [/\b(j\s*v\s*p)\b/gi, 'JVP'],
    [/\b(j\s*v\s*d|jugular\s+venous\s+distension)\b/gi, 'JVD'],
    [/\b(u\s*o\s*p)\b/gi, 'UOP'],
    [/\b(p\s*v\s*r)\b/gi, 'PVR'],
    [/\b(i\s+and\s+o|eyes\s+and\s+ohs)\b/gi, 'I&O'],
    [/\b(s\s*p\s*o\s*2)\b/gi, 'SpO2'],
    [/\b(m\s*a\s*p)\b(?=\s*(?:<|>|\d|is|of|goal|target))/gi, 'MAP'],
    [/\b(milligrams?)\b/gi, 'mg'],
    [/\b(micrograms?)\b/gi, 'mcg'],
    [/\b(milliliters?)\b/gi, 'mL'],
    [/\b(milliequivalents?)\b/gi, 'mEq'],
    [/\b(liters?\s+per\s+minute)\b/gi, 'L/min'],
    [/\b(beats?\s+per\s+minute)\b/gi, 'bpm'],
    [/\b(kilograms?)\b/gi, 'kg'],
    [/\b(q\s*2\s*hours?|q2\s*h)\b/gi, 'q2h'],
    [/\b(q\s*4\s*hours?|q4\s*h)\b/gi, 'q4h'],
    [/\b(q\s*6\s*hours?|q6\s*h)\b/gi, 'q6h'],
    [/\b(q\s*8\s*hours?|q8\s*h)\b/gi, 'q8h'],
    [/\b(q\s*12\s*hours?|q12\s*h)\b/gi, 'q12h'],
    [/\b(b\s*i\s*d)\b/gi, 'BID'],
    [/\b(t\s*i\s*d)\b/gi, 'TID'],
    [/\b(q\s*i\s*d)\b/gi, 'QID'],
    [/\b(p\s*r\s*n)\b/gi, 'PRN'],
    [/\b(q\s*h\s*s)\b/gi, 'qHS'],
    [/\b(a\s*c\s*h\s*s)\b/gi, 'ACHS']
  ];

  function normalize(raw) {
    if (!raw) return '';
    let text = raw.trim();
    const replacements = [
      [/\bnew paragraph\b/gi, '\n\n'],
      [/\bnew line\b/gi, '\n'],
      [/\bnext bullet\b|\bnew bullet\b/gi, '\n- '],
      // "period" / "colon" are clinical words too: only treat as punctuation outside clinical context
      [/(\b[a-z]+\s+)?\bperiod\b/gi, (m, prev) => (prev && /^(refractory|postpartum|postoperative|post-op|incubation|washout|window|grace|recovery|observation|trial|time|waiting|menstrual|latent)\s+$/i.test(prev)) ? m : `${prev || ''}.`],
      [/\bfull stop\b/gi, '.'],
      [/\bcomma\b/gi, ','],
      [/(\b[a-z]+\s+)?\bcolon\b(\s+(?:cancer|polyps?|mass|wall|resection|carcinoma|lesion|perforation|dilation|distension))?/gi,
        (m, prev, next) => (next || (prev && /^(sigmoid|ascending|descending|transverse|right|left|the|of|distal|proximal|entire|whole|redundant|spastic)\s+$/i.test(prev))) ? m : `${prev || ''}:`],
      [/\bsemicolon\b/gi, ';'],
      [/\bquestion mark\b/gi, '?'],
      [/\barrow\b/gi, '->'],
      [/\bplus or minus\b/gi, '+/-'],
      [/\bgreater than or equal to\b/gi, '>='],
      [/\bless than or equal to\b/gi, '<='],
      [/\bgreater than\b/gi, '>'],
      [/\bless than\b/gi, '<'],
      [/\bpercent\b/gi, '%'],
      // Spoken decimals & BP ratios: "3 point 4" -> "3.4", "120 over 80" -> "120/80"
      [/(\d+)\s+point\s+(\d+)/gi, '$1.$2'],
      [/\b(\d{2,3})\s+over\s+(\d{2,3})\b/gi, '$1/$2'],
      // Spoken times multiplier: "times 2" -> "x2"
      [/\btimes\s+(\d+)\b/gi, 'x$1']
    ];
    for (const [pattern, rep] of replacements) {
      text = text.replace(pattern, rep);
    }

    for (const [pattern, rep] of MEDICAL_PHONETIC_FIXES) {
      text = text.replace(pattern, rep);
    }

    // Spoken lab name shorthand when followed directly by a number
    text = text
      .replace(/\bsodium\s+(?=\d)/gi, 'Na ')
      .replace(/\bpotassium\s+(?=\d)/gi, 'K ')
      .replace(/\bcreatinine\s+(?=\d)/gi, 'Cr ')
      .replace(/\bbicarb(?:onate)?\s+(?=\d)/gi, 'HCO3 ')
      .replace(/\bmagnesium\s+(?=\d)/gi, 'Mg ')
      .replace(/\bphosphorus\s+(?=\d)/gi, 'Phos ')
      .replace(/\bcalcium\s+(?=\d)/gi, 'Ca ')
      .replace(/\bblood\s+pressure\s+(?=\d)/gi, 'BP ')
      .replace(/\bheart\s+rate\s+(?=\d)/gi, 'HR ')
      .replace(/\brespiratory\s+rate\s+(?=\d)/gi, 'RR ');

    // Clean spaces before punctuation
    text = text.replace(/\s+([.,:;?%])/g, '$1');
    return text;
  }

  function inferTaskCategory(taskText) {
    if (/\b(lab|bmp|cmp|cbc|lactate|potassium|magnesium|phos|culture|troponin|hgb|inr|vbg|abg|bnp|crp)\b/i.test(taskText)) return 'Lab';
    if (/\b(consult|cardiology|nephrology|gi|gastro|id|infectious|pulm|neuro|surgery|pt|ot|icu|call)\b/i.test(taskText)) return 'Consult';
    if (/\b(cxr|ct|mri|echo|tte|ultrasound|x-ray|imaging|scan|doppler)\b/i.test(taskText)) return 'Imaging';
    if (/\b(discharge|dispo|rehab|snf|prescription|med rec|home|case management|script)\b/i.test(taskText)) return 'Dispo';
    if (/\b(family|wife|husband|son|daughter|spouse|poa|update)\b/i.test(taskText)) return 'Family';
    if (/\b(order|replete|hold|start|stop|switch|transition|drip|antibiotic|lasix|heparin|insulin)\b/i.test(taskText)) return 'Order';
    if (/\b(picc|egd|cath|line|paracentesis|procedure|consent|biopsy|intubat)\b/i.test(taskText)) return 'Procedure';
    return 'General';
  }

  /**
   * Parses a typed or pasted patient summary into form fields.
   * Extracts demographics, acuity, code status, allergies, diagnosis,
   * vitals, labs, outputs/I&O, weight, consults, tasks, contingencies, and disposition.
   */
  function parse(raw) {
    const text = normalize(raw || '');
    const out = {
      consults: [],
      tasks: []
    };
    if (!text) return out;

    const lower = text.toLowerCase();

    // 1. Room (e.g. "room 415B", "room 415 bravo", "bed 402A", "in 412")
    const phoneticMap = { alpha: 'A', bravo: 'B', charlie: 'C', delta: 'D' };
    const roomPhonetic = text.match(/\b(?:room|bed)\s+(\d{2,4})\s*(alpha|bravo|charlie|delta|[a-d])\b/i);
    const roomSimple = text.match(/\b(?:room|bed)\s+([a-z0-9-]{2,8})\b/i)
      || text.match(/\bin\s+(\d{3,4}[a-d]?)\b/i);
    if (roomPhonetic) {
      const suf = phoneticMap[roomPhonetic[2].toLowerCase()] || roomPhonetic[2].toUpperCase();
      out.room = `${roomPhonetic[1]}${suf}`;
    } else if (roomSimple) {
      out.room = roomSimple[1].toUpperCase();
    }

    // 2. Age & Sex (handles "72 year old gentleman", "68-year-old female", "54M", "age 81 woman")
    const ageSexM = text.match(/\b(\d{1,3})\s*(?:-?\s*year[\s-]?old\s*|yo\s*|y\/o\s*)?(male|female|gentleman|man|woman|lady|m|f)\b/i);
    if (ageSexM) {
      const parsedAge = Number(ageSexM[1]);
      if (parsedAge > 0 && parsedAge <= 120) out.age = parsedAge;
      if (ageSexM[2]) {
        out.sex = /^(f|female|woman|lady)/i.test(ageSexM[2]) ? 'F' : 'M';
      }
    } else {
      const ageOnly = text.match(/\b(?:age|aged)\s+(\d{1,3})\b/i);
      if (ageOnly) out.age = Number(ageOnly[1]);
      if (/\b(female|woman|lady|she|her|mrs\.?|ms\.?)\b/i.test(text)) out.sex = 'F';
      else if (/\b(male|gentleman|man|he|his|mr\.?)\b/i.test(text)) out.sex = 'M';
    }

    // 3. Hospital Day
    const hdM = text.match(/\b(?:hospital day|hosp day|hd|day)\s*#?\s*(\d{1,3})\b/i);
    if (hdM) out.hospitalDay = Number(hdM[1]);

    // 4. Name (handles "patient John Smith", "name is Maria Garcia", "Mr. Robert Chen", "this is Sarah Jenkins", or name right after room)
    const nonNameWords = new Set([
      'room', 'bed', 'sick', 'stable', 'watcher', 'critical', 'unstable', 'full', 'code',
      'dnr', 'dni', 'comfort', 'care', 'male', 'female', 'man', 'woman', 'gentleman', 'lady',
      'admitted', 'presenting', 'diagnosis', 'allergies', 'allergic', 'nkda', 'vitals', 'labs',
      'year', 'old', 'patient', 'this', 'here', 'with', 'for', 'the', 'and', 'new', 'very', 'day',
      'hospital', 'sepsis', 'pneumonia', 'heart', 'failure', 'bleed', 'stroke', 'chest', 'pain',
      'is', 'a', 'an', 'has', 'was', 'with', 'in', 'on', 'at', 'from', 'who', 'that'
    ]);
    const cleanCandidateName = (rawName) => {
      if (!rawName) return null;
      const parts = rawName.trim().split(/\s+/).filter(Boolean);
      const kept = [];
      for (const w of parts) {
        const clean = w.replace(/[^a-zA-Z'-]/g, '');
        if (!clean || nonNameWords.has(clean.toLowerCase())) break;
        kept.push(clean.charAt(0).toUpperCase() + clean.slice(1));
        if (kept.length >= 3) break;
      }
      return kept.length >= 1 ? kept.join(' ') : null;
    };

    const namePatterns = [
      /\b(?:patient(?:'s)?\s+name\s+is|name\s+is|named|patient\s+is|patient)\s+([a-z][a-z'-]+(?:\s+[a-z][a-z'-]+){0,2})/i,
      /\b(?:mr\.?|mrs\.?|ms\.?)\s+([a-z][a-z'-]+(?:\s+[a-z][a-z'-]+){0,2})/i,
      /\b(?:gentleman|man|woman|lady|male|female),?\s+(?:named\s+)?([A-Z][a-z'-]+(?:\s+[A-Z][a-z'-]+){1,2})/,
      /\bthis\s+is\s+(?:a\s+\d{1,3}[\s-]*year[\s-]*old\s+(?:male|female|man|woman|gentleman|lady)\s+)?([A-Z][a-z'-]+(?:\s+[A-Z][a-z'-]+){1,2})/
    ];
    for (const pat of namePatterns) {
      const m = text.match(pat);
      const candidate = cleanCandidateName(m?.[1]);
      if (candidate) {
        out.name = candidate;
        break;
      }
    }
    if (!out.name && (roomPhonetic || roomSimple)) {
      const rm = roomPhonetic || roomSimple;
      const afterRoom = text.slice(text.indexOf(rm[0]) + rm[0].length).replace(/^[\s,:-]+/, '');
      const guess = afterRoom.match(/^([a-z][a-z'-]+(?:\s+[a-z][a-z'-]+){1,2})/i);
      const candidate = cleanCandidateName(guess?.[1]);
      if (candidate) out.name = candidate;
    }

    // 5. Code Status
    if (/\bdnr\s*(?:and|\/|\+)?\s*dni\b/i.test(text) || /\bdo not resuscitate.*do not intubate\b/i.test(text)) {
      out.codeStatus = 'DNR / DNI';
    } else if (/\bcomfort\s*care\b|\bhospice\b/i.test(text)) {
      out.codeStatus = 'Comfort Care';
    } else if (/\bdnr\b|\bdo not resuscitate\b/i.test(text)) {
      out.codeStatus = 'DNR / Full Intubation';
    } else if (/\bfull\s*code\b/i.test(text)) {
      out.codeStatus = 'Full Code';
    }

    // 6. Acuity / Priority
    if (/\b(very sick|sick|critical|unstable|septic shock|hypotensive|icu watch|high risk|decompensat)\b/i.test(text)) {
      out.priority = 'sick';
    } else if (/\b(watcher|watch closely|borderline|monitoring closely|moderate)\b/i.test(text)) {
      out.priority = 'watcher';
    } else if (/\b(discharge ready|discharge today|going home today|dc today|ready for discharge|ready to go home)\b/i.test(text)) {
      out.priority = 'discharge';
    } else if (/\b(stable|doing well|routine)\b/i.test(text)) {
      out.priority = 'stable';
    }

    // 7. Allergies
    if (/\b(no known drug allergies|no drug allergies|no allergies|nkda)\b/i.test(text)) {
      out.allergies = 'NKDA';
    } else {
      const algM = text.match(/\b(?:allerg(?:y|ies|ic)\s*(?:to|are|:)?\s+)([^.;\n]+?)(?=\s+(?:diagnosis|dx|admitted|came in|presenting|vitals|labs|outputs|weight|consult|need to|needs|task|if |full code|dnr|priority|sick|watcher|stable|discharge|disposition)|$|[.;,])/i)
        || text.match(/\b([a-z]+(?:\s+and\s+[a-z]+)?)\s+allerg(?:y|ies)\b/i);
      if (algM && algM[1]) out.allergies = algM[1].trim();
    }

    // 8. Primary Diagnosis
    const dxM = text.match(/\b(?:primary\s+)?(?:diagnosis|dx|admitted\s+(?:for|with)|came\s+in\s+(?:for|with)|presenting\s+(?:for|with)|here\s+(?:for|with))\s*(?:is|:)?\s+([^.;\n]+?)(?=\s+(?:vitals|bp|blood pressure|heart rate|labs|wbc|hemoglobin|creatinine|potassium|lactate|outputs|i&o|i and o|weight|consult|need to|needs to|task|to do|if |contingency|full code|dnr|allerg|discharge|disposition|he is|she is|they are)|$|[.;])/i);
    if (dxM && dxM[1]) {
      out.primaryDx = dxM[1].trim().replace(/^(?:a|an)\s+/i, '');
      out.primaryDx = out.primaryDx.charAt(0).toUpperCase() + out.primaryDx.slice(1);
    }

    // 9. Vitals extraction
    const vitalsParts = [];
    const vitalsClause = text.match(/\bvitals?\s*(?:are|:)?\s+([^.;\n]+?)(?=\s+(?:labs|outputs|i&o|weight|consult|need to|task|if |disposition|discharge)|$|[.;])/i);
    if (vitalsClause) {
      vitalsParts.push(vitalsClause[1].trim());
    } else {
      const tempM = text.match(/\b(?:temp(?:erature)?|t)\s*(?:is|of)?\s*(\d{2,3}(?:\.\d)?)\b/i);
      const hrM = text.match(/\b(?:heart rate|hr|pulse)\s*(?:is|of|to)?\s*(\d{2,3})\b/i);
      const bpM = text.match(/\b(?:blood pressure|bp)\s*(?:is|of)?\s*(\d{2,3})\s*(?:over|\/)\s*(\d{2,3})\b/i);
      const spo2M = text.match(/\b(?:spo2|o2 sat|satting|oxygen)\s*(?:is|at|of)?\s*(\d{2,3}\s*%?(?:\s+on\s+\d+\s*(?:l|liters?)\s*(?:nc|nasal cannula|o2)?)?)/i);
      if (tempM) vitalsParts.push(`T ${tempM[1]}`);
      if (hrM) vitalsParts.push(`HR ${hrM[1]}`);
      if (bpM) vitalsParts.push(`BP ${bpM[1]}/${bpM[2]}`);
      if (spo2M) vitalsParts.push(`SpO2 ${spo2M[1].trim()}`);
    }
    if (vitalsParts.length) out.vitalsSummary = vitalsParts.join(' | ');

    // 10. Labs extraction
    const labParts = [];
    const labsClause = text.match(/\blabs?\s*(?:show|are|:)?\s+([^.;\n]+?)(?=\s+(?:vitals|outputs|i&o|weight|consult|need to|task|if |disposition|discharge)|$|[.;])/i);
    if (labsClause) {
      labParts.push(labsClause[1].trim());
    } else {
      const labRegexes = [
        ['WBC', /\b(?:wbc|white count)\s*(?:is|of)?\s*(\d+(?:\.\d+)?)/i],
        ['Hgb', /\b(?:hgb|hemoglobin)\s*(?:is|of)?\s*(\d+(?:\.\d+)?)/i],
        ['Plt', /\b(?:platelets?|plt)\s*(?:is|of)?\s*(\d+(?:\.\d+)?)/i],
        ['Cr', /\b(?:creatinine|cr)\s*(?:is|of|bumped to|up to)?\s*(\d+(?:\.\d+)?)/i],
        ['K', /\b(?:potassium|k)\s*(?:is|of)?\s*(\d+(?:\.\d+)?)/i],
        ['Na', /\b(?:sodium|na)\s*(?:is|of)?\s*(\d{3})/i],
        ['Mg', /\b(?:magnesium|mag|mg)\s*(?:is|of)?\s*(\d+(?:\.\d+)?)/i],
        ['Lactate', /\blactate\s*(?:is|of)?\s*(\d+(?:\.\d+)?)/i],
        ['Trop', /\btroponin\s*(?:is|of|peaked at)?\s*(\d+(?:\.\d+)?)/i],
        ['BNP', /\bbnp\s*(?:is|of)?\s*(\d+(?:\.\d+)?)/i]
      ];
      for (const [label, rx] of labRegexes) {
        const m = text.match(rx);
        if (m) labParts.push(`${label} ${m[1]}`);
      }
    }
    if (labParts.length) out.labsSummary = labParts.join(', ');

    // 11. Outputs / I&O
    const ioM = text.match(/\b(?:outputs?|i&o|i\s+and\s+o|urine output|uop|net\s+(?:positive|negative|plus|minus))\s*(?:is|are|:)?\s*([^.;\n]+?)(?=\s+(?:weight|labs|vitals|consult|need to|task|if |disposition|discharge)|$|[.;])/i);
    if (ioM) out.ioSummary = ioM[0].trim();

    // 12. Weight
    const wtM = text.match(/\b(?:daily\s+)?weight\s*(?:is|of|:)?\s*([^.;\n]+?)(?=\s+(?:outputs|i&o|labs|vitals|consult|need to|task|if |disposition|discharge)|$|[.;])/i)
      || text.match(/\b(\d{2,3}(?:\.\d)?\s*(?:kg|kilograms?|lbs?|pounds?)(?:\s+(?:up|down)\s+[^,.;]+)?)/i);
    if (wtM) out.weightSummary = (wtM[1] || wtM[0]).trim();

    // 13. Consults
    const specialtyCatalog = [
      ['Cardiology', /\bcardiology|cards\b/i],
      ['Nephrology', /\bnephrology|renal\b/i],
      ['Gastroenterology', /\bgastroenterology|\bgi\b/i],
      ['Infectious Disease', /\binfectious disease|\bid\s+consult\b/i],
      ['Pulmonology', /\bpulmonology|pulm\b/i],
      ['Critical Care / ICU', /\bcritical care|\bicu\b|\bmicu\b/i],
      ['Neurology', /\bneurology|neuro\b/i],
      ['General Surgery', /\bsurgery|surgical\b/i],
      ['Hematology / Oncology', /\bhematology|oncology|heme[\s-]?onc\b/i],
      ['Endocrinology', /\bendocrinology|endo\b/i],
      ['Podiatry', /\bpodiatry\b/i],
      ['Urology', /\burology\b/i],
      ['Physical Therapy', /\bphysical therapy|\bpt\/ot\b/i],
      ['Case Management', /\bcase management\b/i],
      ['Addiction Medicine', /\baddiction medicine\b/i],
      ['Palliative Care', /\bpalliative\b/i]
    ];
    if (/\b(consult|following|called|on board|need\s+[a-z]+\s+consult|page)\b/i.test(lower)) {
      for (const [svc, rx] of specialtyCatalog) {
        if (rx.test(text)) {
          out.consults.push({ service: svc, status: 'Pending', notes: 'Added via voice intake' });
        }
      }
    }

    // 14. Tasks / Action items
    const clauses = text.split(/(?:[.!?\n]+|;\s*|\band\s+(?=(?:need to|needs to|check|recheck|order|replete|follow up|call|start|hold|get|obtain|task|to do)\b))/i);
    const seenTasks = new Set();
    for (const rawClause of clauses) {
      const c = rawClause.trim();
      if (c.length < 6) continue;
      // Skip "if ..." contingency sentences from task extraction
      if (/^if\b/i.test(c)) continue;
      const taskM = c.match(/^(?:(?:we\s+)?(?:need to|needs to|have to|must|should|plan to|task|to[\s-]?do)\s+(.+)|((?:check|recheck|follow up|order|replete|call|start|hold|obtain|get|schedule|confirm|update family)\b.+))$/i);
      if (taskM) {
        const taskBody = (taskM[1] || taskM[2] || '').trim().replace(/^[,\s:-]+/, '');
        if (taskBody.length >= 4 && !seenTasks.has(taskBody.toLowerCase())) {
          seenTasks.add(taskBody.toLowerCase());
          const urgent = /\b(stat|urgent|asap|immediately|now)\b/i.test(taskBody);
          out.tasks.push({
            text: taskBody.charAt(0).toUpperCase() + taskBody.slice(1),
            category: inferTaskCategory(taskBody),
            urgent
          });
        }
      }
    }

    // 15. Contingencies ("if [trigger] (then) [action]" or "contingency ...")
    const contMatches = [];
    const contExplicit = text.match(/\bcontingenc(?:y|ies)\s*(?:is|are|:)?\s*([^.\n]+)/i);
    if (contExplicit) contMatches.push(contExplicit[1].trim());
    const ifRegex = /\bif\s+[^.!?\n]{8,180}/gi;
    let ifM;
    while ((ifM = ifRegex.exec(text)) !== null) {
      const snippet = ifM[0].trim();
      if (!contMatches.some(existing => existing.includes(snippet))) {
        contMatches.push(snippet);
      }
    }
    if (contMatches.length) out.contingencies = contMatches.join('\n');

    // 16. Disposition
    const dispoM = text.match(/\b(?:disposition|dispo|discharge\s+plan|discharge\s+to|needs\s+(?:rehab|acute rehab|snf|skilled nursing)|going\s+home\b[^.;\n]*)\s*(?:is|:)?\s*([^.;\n]*)/i);
    if (dispoM) out.disposition = dispoM[0].trim();

    // 17. One-Liner & Clinical Notes
    out.oneLiner = text.length > 240 ? text.slice(0, 237).trim() + '...' : text;
    out.clinicalNotes = text;

    return out;
  }

  return { parse, normalize };
})();
