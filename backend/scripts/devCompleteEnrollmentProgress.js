require("dotenv").config();

const models = require("../models/models");
const sequelize = require("../db");
const {
    lockEnrollment,
    recalculateEnrollmentProgress,
} = require("../services/enrollment/enrollmentCompletion.service");

const {
    Program,
    Theme,
    Punct,
    Test,
    UserContentProgress,
} = models;

async function main() {
    const enrollmentId = Number(process.argv[2]);

    if (!enrollmentId) {
        throw new Error("Передай enrollmentId: node scripts/devCompleteEnrollmentProgress.js 22");
    }

    const updatedEnrollment = await sequelize.transaction(async transaction => {
        const enrollment = await lockEnrollment(enrollmentId, transaction);

        const program = await Program.findByPk(enrollment.programId, {
            transaction,
            include: [
                {
                    model: Theme,
                    include: [{ model: Punct, include: [{ model: Test, where: { status: "published" }, required: false }] }],
                },
                { model: Test, where: { status: "published" }, required: false },
            ],
        });
        if (!program) throw new Error("Program не найдена");

        const tests = program.themes.flatMap(theme => theme.puncts.flatMap(punct => punct.tests));
        if (program.test) tests.push(program.test);

        for (const test of tests) {
            const where = { enrollmentId, contentType: "test", contentId: test.id };
            const values = { status: "completed", score: 100, completedAt: new Date() };
            const [progress, created] = await UserContentProgress.findOrCreate({
                where,
                defaults: values,
                transaction,
            });
            if (!created) await progress.update(values, { transaction });
        }

        const result = await recalculateEnrollmentProgress(enrollment, transaction);
        return result.enrollment;
    });

    console.log("Enrollment:", {
        id: updatedEnrollment.id,
        status: updatedEnrollment.status,
        progress_percent: updatedEnrollment.progress_percent,
        completed_at: updatedEnrollment.completed_at,
    });

    await sequelize.close();
}

main().catch(async e => {
    console.error(e);
    await sequelize.close();
    process.exit(1);
});