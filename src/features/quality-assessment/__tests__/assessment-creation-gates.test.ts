// ===== FILE: src/features/quality-assessment/__tests__/assessment-creation-gates.test.ts =====
// ============================================================
// Automated tests — Assessment creation gates (بوابات إنشاء التقييمات)
// Run:  npx tsx src/features/quality-assessment/__tests__/assessment-creation-gates.test.ts
// Pure logic under test (لا قاعدة بيانات) — يتحقق من أن منطق التخويل للمراحل
// هو البوابة الوحيدة عند الإنشاء، وأن لا شيء فيه يحدّ عدد التقييمات:
//  1) مصفوفة getUserStageGrant لكل الأدوار — سلوك قائم لا يتغير (حفاظًا على
//     الصلاحيات وعزل المراحل — قرار موثق في lib/permissions.ts)
//  2) isStageAllowed: مرحلة صحيحة/غير صحيحة، ضمن التعيين/خارجه
//  3) assertStageCreationAllowed: رسائل الحجب الواضحة لحساب بلا مراحل
//  4) الإنشاء المتكرر لنفس المدرسة/المرحلة: التخويل لا يُستهلك ولا يُحتسب —
//     الاستدعاء المتكرر لنفس المرحلة ينجح دائمًا (لا حدّ عدّ في منطق التخويل،
//     ولا قيد فريد على Assessment في prisma/schema.prisma — التحقق قاعدي منفصل)
// الملكية (assessorId) ونطاق المدرسة/الفرع مفروضان في createNewAssessment نفسها
// وعبر assertAssessmentAccess — خارج نطاق هذا الملف عمدًا.
// ============================================================
import assert from "node:assert/strict"
import {
  getUserStageGrant,
  isStageAllowed,
  assertStageCreationAllowed,
  type CurrentUser
} from "../../../lib/permissions"

let passed = 0
let failed = 0

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    passed++
    console.log(`  ✓ ${name}`)
  } catch (err) {
    failed++
    console.error(`  ✗ ${name}`)
    console.error(err)
  }
}

/** مستخدم اختبار بأقل الحقول التي تقرأها دوال التخويل */
function user(partial: { role: string; stages: string[]; schoolId?: string | null; branchId?: string | null }): CurrentUser {
  return {
    id: "u-test",
    name: "مستخدم اختبار",
    email: "test@example.com",
    password: "x",
    role: partial.role,
    status: "ACTIVE",
    schoolId: partial.schoolId ?? "s1",
    branchId: partial.branchId ?? null,
    stages: partial.stages,
    createdAt: new Date(),
    updatedAt: new Date()
  } as unknown as CurrentUser
}

async function main() {
  console.log("— getUserStageGrant: مصفوفة الأدوار (سلوك قائم لا يتغير) —")

  await test("SUPER_ADMIN → وصول كامل (ALL)", () => {
    const g = getUserStageGrant(user({ role: "SUPER_ADMIN", stages: [] }))
    assert.equal(g.mode, "ALL")
  })

  await test("SCHOOL_MANAGER → وصول كامل (ALL)", () => {
    const g = getUserStageGrant(user({ role: "SCHOOL_MANAGER", stages: [] }))
    assert.equal(g.mode, "ALL")
  })

  await test("BRANCH_MANAGER بلا مراحل → ALL (السلوك الاحتياطي الموثق)", () => {
    const g = getUserStageGrant(user({ role: "BRANCH_MANAGER", stages: [] }))
    assert.equal(g.mode, "ALL")
  })

  await test("BRANCH_MANAGER بمراحل → LIMITED بمرحلته فقط", () => {
    const g = getUserStageGrant(user({ role: "BRANCH_MANAGER", stages: ["PRIMARY"] }))
    assert.deepEqual(g, { mode: "LIMITED", stages: ["PRIMARY"] })
  })

  await test("QUALITY_ASSESSOR بلا مراحل → LIMITED فارغة (البوابة الموثقة)", () => {
    const g = getUserStageGrant(user({ role: "QUALITY_ASSESSOR", stages: [] }))
    assert.deepEqual(g, { mode: "LIMITED", stages: [] })
  })

  await test("QUALITY_ASSESSOR بمراحل → LIMITED بمراحله بالترتيب", () => {
    const g = getUserStageGrant(user({ role: "QUALITY_ASSESSOR", stages: ["PRIMARY", "SECONDARY"] }))
    assert.deepEqual(g, { mode: "LIMITED", stages: ["PRIMARY", "SECONDARY"] })
  })

  console.log("— isStageAllowed: صحة القيمة والنطاق —")

  await test("ALL يقبل أي مرحلة صحيحة ويرفض قيمة غير صحيحة", () => {
    const g = getUserStageGrant(user({ role: "SCHOOL_MANAGER", stages: [] }))
    assert.equal(isStageAllowed(g, "KINDERGARTEN"), true)
    assert.equal(isStageAllowed(g, "NOT_A_STAGE"), false)
  })

  await test("LIMITED يقبل المعيّن ويرفض غير المعيّن", () => {
    const g = getUserStageGrant(user({ role: "QUALITY_ASSESSOR", stages: ["PRIMARY"] }))
    assert.equal(isStageAllowed(g, "PRIMARY"), true)
    assert.equal(isStageAllowed(g, "SECONDARY"), false)
    assert.equal(isStageAllowed(g, "NOT_A_STAGE"), false)
  })

  console.log("— assertStageCreationAllowed: بوابة الإنشاء على الخادم —")

  await test("مشرف بلا مراحل → يُحجب برسالة واضحة توجّهه لتعيين المراحل", async () => {
    await assert.rejects(
      assertStageCreationAllowed(user({ role: "QUALITY_ASSESSOR", stages: [] }), "PRIMARY"),
      /لم يتم تعيين أي مراحل تعليمية لحسابك/
    )
  })

  await test("مشرف بمراحل يحاول مرحلة غير معينة → يُحجب برسالة تحدد المسموح", async () => {
    await assert.rejects(
      assertStageCreationAllowed(user({ role: "QUALITY_ASSESSOR", stages: ["PRIMARY"] }), "SECONDARY"),
      /مرحلة غير معينة على حسابك/
    )
  })

  await test("مشرف بمراحل ينشئ في مرحلته المعينة → ينجح", async () => {
    await assert.doesNotReject(
      assertStageCreationAllowed(user({ role: "QUALITY_ASSESSOR", stages: ["PRIMARY"] }), "PRIMARY")
    )
  })

  await test("قيمة مرحلة غير صحيحة تُرفض قبل أي فحص تخويل (لا ثقة بالعميل)", async () => {
    await assert.rejects(
      assertStageCreationAllowed(user({ role: "SCHOOL_MANAGER", stages: [] }), "NOT_A_STAGE"),
      /المرحلة التعليمية المحددة غير صحيحة/
    )
  })

  await test("مدير قسم بلا مراحل (ALL الاحتياطي) ينشئ في أي مرحلة صحيحة → ينجح", async () => {
    await assert.doesNotReject(
      assertStageCreationAllowed(user({ role: "BRANCH_MANAGER", stages: [] }), "SECONDARY")
    )
  })

  await test("مدير قسم بمراحل يحاول خارج تعيينه → يُحجب", async () => {
    await assert.rejects(
      assertStageCreationAllowed(user({ role: "BRANCH_MANAGER", stages: ["KINDERGARTEN"] }), "SECONDARY"),
      /مرحلة غير معينة على حسابك/
    )
  })

  await test("مدير عام ومدير النظام ينشئان في أي مرحلة → ينجح", async () => {
    await assert.doesNotReject(
      assertStageCreationAllowed(user({ role: "SCHOOL_MANAGER", stages: [] }), "INTERMEDIATE")
    )
    await assert.doesNotReject(
      assertStageCreationAllowed(user({ role: "SUPER_ADMIN", stages: [] }), "INTERMEDIATE")
    )
  })

  console.log("— لا حدّ للعدد في منطق التخويل (إنشاء متكرر لنفس المدرسة/المرحلة) —")

  await test("ثلاثة إنشاءات متتالية لنفس المرحلة بنفس التخويل → كلها تنجح (لا استهلاك ولا عدّ)", async () => {
    const u = user({ role: "QUALITY_ASSESSOR", stages: ["PRIMARY"] })
    for (let i = 0; i < 3; i++) {
      await assert.doesNotReject(assertStageCreationAllowed(u, "PRIMARY"))
    }
  })

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`)
  if (failed > 0) process.exit(1)
}

main()