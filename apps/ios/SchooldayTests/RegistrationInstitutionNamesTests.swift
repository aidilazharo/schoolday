import XCTest
@testable import Schoolday

final class RegistrationInstitutionNamesTests: XCTestCase {
    func testCanonicalDisplayAndSearchAliases() {
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH MENENGAH SAINS SULTAN ISKANDAR"),"SMS SULTAN ISKANDAR")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH AGAMA AL-ISLAHIYAH (MENENGAH)"),"SA AL-ISLAHIYAH (MENENGAH)")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH MENENGAH RENDAH AGAMA JOHOL"),"SMRA JOHOL")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH RENDAH AGAMA BERSEPADU BATU PAHAT"),"SRAB BATU PAHAT")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH RENDAH AGAMA TENGKU AMALIN A'ISHAH PUTRI"),"SRA TENGKU AMALIN A'ISHAH PUTRI")
        XCTAssertEqual(RegistrationInstitutionNames.display("KOLEJ VOKASIONAL SERI ISKANDAR"),"KV SERI ISKANDAR")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH RENDAH AGAMAX"),"SEKOLAH RENDAH AGAMAX")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH AGAMAX"),"SEKOLAH AGAMAX")
        XCTAssertEqual(RegistrationInstitutionNames.display("kolej  vokasional   Contoh"),"KV Contoh")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH MENENGAH AGAMA MAJU"),"SMA MAJU")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH BERASRAMA PENUH INTEGRASI MAJU"),"SBPI MAJU")
        XCTAssertEqual(RegistrationInstitutionNames.display("MAKTAB RENDAH SAINS MARA MAJU"),"MRSM MAJU")
        XCTAssertEqual(RegistrationInstitutionNames.display("SEKOLAH MENENGAH AGAMAX"),"SEKOLAH MENENGAH AGAMAX")
        XCTAssertEqual(RegistrationInstitutionNames.display("UNIVERSITI ISLAM ANTARABANGSA MALAYSIA (UIA / UIAM)"),"UNIVERSITI ISLAM ANTARABANGSA MALAYSIA")
        for query in ["sekolah   jenis","sjkc maju"] {
            XCTAssertTrue(RegistrationInstitutionNames.matches(id:"test-school",name:"SJK(C) MAJU",canonicalName:"Sekolah Jenis Kebangsaan (Cina) Maju",search:query))
        }
        XCTAssertTrue(RegistrationInstitutionNames.matches(id:"my-uia",name:"UNIVERSITI ISLAM ANTARABANGSA MALAYSIA",canonicalName:nil,search:"UIAM"))
        XCTAssertFalse(RegistrationInstitutionNames.matches(id:"other-university",name:"Universiti Contoh",canonicalName:nil,search:"UIAM"))
    }
    func testLiveCrestsUseExactIdsWithoutDemoAliases() {
        XCTAssertEqual(liveInstitutionLogoChannel("my-sk-cyberjaya"), "school")
        XCTAssertEqual(liveInstitutionLogoChannel("my-smk-cyberjaya"), "secondary")
        XCTAssertEqual(liveInstitutionLogoChannel("my-um"), "university")
        XCTAssertEqual(liveInstitutionLogoChannel("my-uia"), "my-uia")
        for alias in ["sk", "smk", "um", "school", "university", "class", "support-um", ""] {
            XCTAssertEqual(liveInstitutionLogoChannel(alias), "")
        }
    }

}
