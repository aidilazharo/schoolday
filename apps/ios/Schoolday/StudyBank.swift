// Generated from shared/study-to-play/quiz.json; do not edit.
struct StudyQuestion { let id: String; let prompt: String; let answer: Int }
struct StudyBand { let label: String; let questions: [StudyQuestion] }
enum StudyBank {
    static let required = [1, 3, 5, 10]
    static let minutes = [15, 30, 60, 120]
    static let bands: [StudyBand] = [
        StudyBand(label: "Ages 5–6", questions: [
            StudyQuestion(id: "e0", prompt: "1 + 1 = ?", answer: 2),
            StudyQuestion(id: "e1", prompt: "2 + 1 = ?", answer: 3),
            StudyQuestion(id: "e2", prompt: "3 + 1 = ?", answer: 4),
            StudyQuestion(id: "e3", prompt: "4 + 1 = ?", answer: 5),
            StudyQuestion(id: "e4", prompt: "5 + 1 = ?", answer: 6),
            StudyQuestion(id: "e5", prompt: "6 + 1 = ?", answer: 7),
            StudyQuestion(id: "e6", prompt: "1 + 2 = ?", answer: 3),
            StudyQuestion(id: "e7", prompt: "2 + 2 = ?", answer: 4),
            StudyQuestion(id: "e8", prompt: "3 + 2 = ?", answer: 5),
            StudyQuestion(id: "e9", prompt: "4 + 2 = ?", answer: 6),
            StudyQuestion(id: "e10", prompt: "5 + 2 = ?", answer: 7),
            StudyQuestion(id: "e11", prompt: "6 + 2 = ?", answer: 8)
        ]),
        StudyBand(label: "Ages 7–12", questions: [
            StudyQuestion(id: "p0", prompt: "2 × 2 = ?", answer: 4),
            StudyQuestion(id: "p1", prompt: "3 × 3 = ?", answer: 9),
            StudyQuestion(id: "p2", prompt: "4 × 4 = ?", answer: 16),
            StudyQuestion(id: "p3", prompt: "5 × 5 = ?", answer: 25),
            StudyQuestion(id: "p4", prompt: "6 × 6 = ?", answer: 36),
            StudyQuestion(id: "p5", prompt: "7 × 2 = ?", answer: 14),
            StudyQuestion(id: "p6", prompt: "8 × 3 = ?", answer: 24),
            StudyQuestion(id: "p7", prompt: "9 × 4 = ?", answer: 36),
            StudyQuestion(id: "p8", prompt: "10 × 5 = ?", answer: 50),
            StudyQuestion(id: "p9", prompt: "11 × 6 = ?", answer: 66),
            StudyQuestion(id: "p10", prompt: "12 × 2 = ?", answer: 24),
            StudyQuestion(id: "p11", prompt: "13 × 3 = ?", answer: 39)
        ]),
        StudyBand(label: "Ages 13–17", questions: [
            StudyQuestion(id: "s0", prompt: "2x + 3 = 7. Find x.", answer: 2),
            StudyQuestion(id: "s1", prompt: "3x + 4 = 13. Find x.", answer: 3),
            StudyQuestion(id: "s2", prompt: "4x + 5 = 21. Find x.", answer: 4),
            StudyQuestion(id: "s3", prompt: "5x + 6 = 31. Find x.", answer: 5),
            StudyQuestion(id: "s4", prompt: "2x + 7 = 19. Find x.", answer: 6),
            StudyQuestion(id: "s5", prompt: "3x + 8 = 29. Find x.", answer: 7),
            StudyQuestion(id: "s6", prompt: "4x + 9 = 41. Find x.", answer: 8),
            StudyQuestion(id: "s7", prompt: "5x + 10 = 55. Find x.", answer: 9),
            StudyQuestion(id: "s8", prompt: "2x + 11 = 31. Find x.", answer: 10),
            StudyQuestion(id: "s9", prompt: "3x + 12 = 45. Find x.", answer: 11),
            StudyQuestion(id: "s10", prompt: "4x + 13 = 61. Find x.", answer: 12),
            StudyQuestion(id: "s11", prompt: "5x + 14 = 79. Find x.", answer: 13)
        ])
    ]
}
