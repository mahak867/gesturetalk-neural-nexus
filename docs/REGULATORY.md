# GestureTalk: likely regulatory path in India

> **Draft by the GestureTalk team, 20 Dec 2026. This is not legal or regulatory advice, and nothing here has been reviewed by CDSCO or a regulatory consultant.** GestureTalk has no licence, registration, approval or certification of any kind. Where we are unsure, we say so. Every specific fact below comes from an official source we opened, listed at the end; anything else is our reasoning.

## 1. The rules that apply

- **Medical Devices Rules, 2017** (G.S.R. 78(E), 31 Jan 2017, in force from 1 Jan 2018, since amended) govern devices in India, including risk classes A (low) to D (high), licences, and clinical investigations. [MDR 2017]
- **CDSCO Guidance Document on Medical Device Software** (Doc. No. CDSCO/MD/GD/MDSW/01/2026) explains how the 2017 Rules apply to software. It followed a draft published for comment in October 2025. It is guidance, not law, and says CDSCO confirms each product's class. [MDSW guidance] [MDSW draft]
- **S.O. 648(E), 11 Feb 2020** widened the definition of a medical device. We have seen it listed on CDSCO's Medical Devices Rules page but have not read its full text, so we do not quote it here. [CDSCO MDR page]

## 2. Is GestureTalk medical device software?

The guidance describes **standalone medical device software** (software that performs a medical purpose without being part of a hardware device) and **embedded** software (part of, or driving, a hardware device). GestureTalk's app is standalone; the glove is an input accessory. [MDSW guidance]

The guidance excludes, among others, general wellness software, software only for teaching or training, general communication and data-transfer tools, and hospital information systems without medical functions. [MDSW guidance]

**Our reading, not confirmed:**

- The **communication aid** (signs, boards, eye pointing, HELP alarm) is aimed at patients who cannot speak because of a disease or injury. That reference to a medical condition means it probably does **not** fit the wellness exclusion. The "general communication tools" exclusion seems aimed at software that moves data, not at an aid that compensates for lost speech. We therefore plan as if the communication aid **is** a medical device, until CDSCO says otherwise.
- The **attention check** (adapted from the CAM-ICU) and the **face pain cue** look much more like medical software, because they relate to detecting a condition (delirium, pain).

## 3. Likely risk class

For standalone software, the guidance sets the class from two things: how serious the healthcare situation is (critical, serious, non-serious) and what the output does (treat or diagnose, drive clinical management, inform clinical management). It lists **screening** with diagnosis, and **triage or early-sign identification** under "drive clinical management". ICU patients and other fragile groups fall under "critical". When several rules apply, the highest class wins. [MDSW guidance]

| Part of GestureTalk | What its output does (our reading) | Situation | Class it could fall in (from the guidance's table) |
|---|---|---|---|
| Communication aid: boards, signs, eye pointing, carer replies | Passes on what the patient says; makes no clinical judgement. At most it "informs" care | Critical in the ICU | **B** if seen as informing clinical management in a critical situation; possibly lower, or outside the rules, if CDSCO treats it as a communication aid with no clinical output. **Unsure.** |
| HELP alarm | Tells a carer the patient asked for help; it does not detect a condition | Critical | Probably the same as the aid (B). An alarm marketed as a patient-monitoring or nurse-call system could be classed higher; we do **not** claim that use. |
| Attention check (delirium screen) | A screen for a condition | Critical | **C or D** if treated as screening / early-sign identification for ICU patients |
| Face pain cue | Flags possible pain | Critical or serious | **B to D** depending on whether CDSCO reads it as informing, driving (early sign), or screening |
| Handoff summary and FHIR export | Formats what the device recorded | — | Probably the same as whatever it summarises; formatting and transfer alone is excluded by the guidance |

**What this means for us.** The screening-like features are what could push the whole product to class C or D, with central licensing and heavier evidence. Two options:

1. **Keep them as non-diagnostic aids**: the attention check only lets the patient answer the nurse's own CAM-ICU questions with a sign and records the answers, with no "screen positive" verdict; the pain cue only prompts the patient to say whether they are in pain, with no level. Whether this is enough to stay out of the screening row is for CDSCO to decide.
2. **Ship a "communication-only" build** for the first licence (aid, HELP, handoff), and keep the attention check and pain cue switched off, or for research use under an approved clinical investigation, until there is evidence to support them.

**Next step:** the guidance says CDSCO publishes classified software and that software not on the list can be submitted for classification. We should ask CDSCO for a classification of the communication-only build before choosing a path. [MDSW guidance]

## 4. Steps, in order

1. **Fix the intended use** in writing (see the scope in [RISK_FILE.md](RISK_FILE.md)). The class follows from it. [MDSW guidance]
2. **Quality management system per ISO 13485.** Needed for any licence. For a student team this means: document control, design controls, supplier control for the glove parts, complaint handling, and corrective action. [MDSW guidance, standards section]
3. **Risk management per ISO 14971**, with IEC/TR 80002-1 for software. [RISK_FILE.md](RISK_FILE.md) is the first draft. [MDSW guidance]
4. **Software lifecycle per IEC 62304**, with IEC 82304-1 (health software safety) and IEC 81001-5-1 (security). The repo already has unit, firmware and end-to-end tests and CI; still missing are a software development plan, requirements traced to tests, a software safety classification, SOUP list (third-party code such as MediaPipe, three.js, Next.js) and a release and problem-resolution process. [MDSW guidance]
5. **Usability engineering per IEC 62366-1**: formative tests with nurses and patients' families, then a summative test of the critical tasks (raise HELP, answer it, teach a sign, clear data between patients). [MDSW guidance]
6. **Machine-learning parts.** The guidance also lists ISO/IEC 23894 and ISO/IEC 42001 for AI. GestureTalk uses MediaPipe's pre-trained models and a personal nearest-neighbour recogniser; we should document that and its limits. [MDSW guidance]
7. **Test licence** to make devices for testing and evaluation (not for sale): applied through the National Single Window System; Form MD-12 for manufacture leads to licence MD-13. [MDSW guidance]
8. **Clinical investigation.** A device with no approved predicate is an *investigational device*, and its first study in humans is a *pilot clinical investigation*. Permission from the Central Licensing Authority (granted in Form MD-23, per the guidance) and approval of an ethics committee are needed before patients are enrolled. Our draft protocol is [CLINICAL_STUDY.md](CLINICAL_STUDY.md). [MDR 2017] [MDSW guidance] **Unsure:** whether a small academic usability study of a class A or B communication aid needs CDSCO permission or only ethics approval. Ask the ethics committee and CDSCO before starting.
9. **Licence to manufacture for sale.** For classes A and B, from the State Licensing Authority; for C and D, from the Central Licensing Authority, through the MD Online portal. Non-sterile, non-measuring class A devices need registration only. [MDSW guidance] [CDSCO MDR page, G.S.R. 777(E)]
10. **After sale:** complaint and adverse-event handling, and keeping the risk file current.

## 5. Other rules to plan for

- **Research ethics:** ICMR *National Ethical Guidelines for Biomedical and Health Research involving Human Participants* (2017), including consent by a legally authorised representative when the patient cannot consent. [ICMR 2017]
- **Trial registration:** CTRI asks that studies be registered before the first patient is enrolled. [CTRI FAQ]
- **Ethics committees:** CDSCO registers ethics committees; the 2017 Rules give device-study duties to them. [CDSCO EC page] [MDR 2017]
- **Data protection:** the Digital Personal Data Protection Act, 2023 and its Rules, notified on 14 Nov 2025 with phased compliance over 18 months. GestureTalk keeps data on the device, but a hospital using it is still responsible for the personal data. [PIB DPDP]

## Sources we opened

- [MDSW guidance] CDSCO, *Guidance Document on Medical Device Software under MDR 2017*, Doc. No. CDSCO/MD/GD/MDSW/01/2026: https://www.cdsco.gov.in/opencms/export/sites/CDSCO_WEB/Pdf-documents/Guidance-document-on-Medical-Device-Software-under-MDR-2017.pdf
- [MDSW draft] CDSCO, *Draft guidance document on Medical Device Software*, 21 Oct 2025 (found by search; not read in full): https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadPublic_NoticesFiles/Draft%20guidance%20document%20on%20Medical%20Device%20Software%2021%2010%202025.pdf
- [MDR 2017] *Medical Devices Rules, 2017* (consolidated, as published by CDSCO): https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2022/m_device/mdr,%202017%20(1).pdf
- [CDSCO MDR page] CDSCO, Acts and Rules: Medical Devices Rules (list of notifications, including S.O. 648(E) and G.S.R. 777(E)): https://cdsco.gov.in/opencms/opencms/en/Acts-and-rules/Medical-Devices-Rules/
- [CDSCO EC page] CDSCO, Clinical Trial: Ethics Committee: https://www.cdsco.gov.in/opencms/opencms/en/Clinical-Trial/Ethics-Committee/
- [ICMR 2017] ICMR, *National Ethical Guidelines for Biomedical and Health Research involving Human Participants*, 2017: https://ethics.ncdirindia.org/asset/pdf/ICMR_National_Ethical_Guidelines.pdf
- [CTRI FAQ] Clinical Trials Registry – India, Frequently Asked Questions: https://ctri.nic.in/Clinicaltrials/faq.php
- [PIB DPDP] Press Information Bureau, backgrounder on the DPDP Rules, 2025: https://pib.gov.in/PressReleasePage.aspx?PRID=2190655

The ISO and IEC standards named above are paid documents; we have not read them in full and cite them only because the CDSCO guidance lists them.
