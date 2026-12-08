const { QueryTypes } = require("sequelize");
const sequelize = require("../../db");
const ApiError = require("../../error/ApiError");
const {
    Program, Theme, Punct, Test, User, UserContentProgress, Enrollment, Certificate, Event,
} = require("../../models/models");
const { sendCompletionEmail } = require("../mail.service");

async function lockEnrollment(enrollmentId, transaction) {
    const enrollment = await Enrollment.findByPk(enrollmentId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
    });

    if (!enrollment) {
        throw ApiError.notFound("Доступ к программе не найден");
    }

    return enrollment;
}

async function ensureCertificate(enrollment, program, transaction, status) {
    const existing = await Certificate.findOne({
        where: { enrollmentId: enrollment.id },
        transaction,
    });

    if (existing) return existing;

    // All certificate creation paths take this lock before allocating a number.
    // Enrollment row locks only serialize requests for the same enrollment.
    await sequelize.query('LOCK TABLE "certificates" IN SHARE ROW EXCLUSIVE MODE', { transaction });

    const type = program.program_type === "ПП" ? "ПП" : "ПК";
    const prefix = `КС/${type}-${new Date().getFullYear()}-`;
    const [{ last_number }] = await sequelize.query(
        `SELECT COALESCE(MAX(substring(certificate_number FROM '[0-9]+$')::numeric), 0)::text AS last_number
         FROM certificates
         WHERE certificate_number ~ :pattern`,
        { replacements: { pattern: `^${prefix}[0-9]+$` }, type: QueryTypes.SELECT, transaction }
    );
    const sequence = String(BigInt(last_number) + 1n).padStart(4, "0");

    return Certificate.create({
        enrollmentId: enrollment.id,
        certificate_number: prefix + sequence,
        status,
    }, { transaction });
}

async function complete(enrollment, program, transaction) {
    const completedNow = enrollment.status !== "completed";
    const certificate = await ensureCertificate(enrollment, program, transaction, "waiting_issue_date");
    const user = await User.findByPk(enrollment.userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
    });

    if (!user) throw ApiError.notFound("Слушатель не найден");

    enrollment.status = "completed";
    enrollment.progress_percent = 100;
    enrollment.completed_at ||= new Date();
    await enrollment.save({ transaction });

    if (completedNow || !user.graduation_date) {
        user.graduation_date = enrollment.completed_at;
        await user.save({ transaction });
    }

    if (completedNow) {
        await Event.create({
            event_text: "Пользователь завершил обучение",
            name: user.name,
            event_id: user.id,
            type: "user",
            organization: user.organization,
        }, { transaction });
    }

    return {
        message: completedNow ? "Обучение завершено" : "Обучение уже было завершено",
        completedNow,
        enrollment,
        certificate,
        notification: completedNow && user.email
            ? { email: user.email, name: user.name, programTitle: program.title }
            : null,
    };
}

async function recalculateEnrollmentProgress(enrollment, transaction) {
    const program = await Program.findByPk(enrollment.programId, {
        transaction,
        include: [
            {
                model: Theme,
                include: [{
                    model: Punct,
                    include: [{ model: Test, where: { status: "published" }, required: false }],
                }],
            },
            { model: Test, where: { status: "published" }, required: false },
        ],
    });

    if (!program) throw ApiError.notFound("Программа не найдена");

    if (enrollment.status === "completed") {
        return complete(enrollment, program, transaction);
    }

    if (enrollment.status !== "active") {
        return { enrollment, completedNow: false };
    }

    const requiredTests = new Set(
        program.themes.flatMap(theme => theme.puncts.flatMap(punct => punct.tests.map(test => test.id)))
    );
    if (program.test) requiredTests.add(program.test.id);

    const passedTests = await UserContentProgress.findAll({
        where: { enrollmentId: enrollment.id, contentType: "test", status: "completed" },
        attributes: ["contentId"],
        transaction,
    });
    const passedIds = new Set(passedTests.map(progress => progress.contentId));
    const passedCount = [...requiredTests].filter(id => passedIds.has(id)).length;

    if (requiredTests.size > 0 && passedCount === requiredTests.size) {
        return complete(enrollment, program, transaction);
    }

    enrollment.progress_percent = requiredTests.size > 0
        ? Math.min(99, Math.round(passedCount / requiredTests.size * 100))
        : 0;
    await enrollment.save({ transaction });

    return { enrollment, completedNow: false };
}

function notifyCompletion(notification) {
    if (!notification) return;

    const { email, name, programTitle } = notification;
    void sendCompletionEmail(email, name || "Слушатель", programTitle)
        .catch(error => console.error("Completion email send failed:", error));
}

async function completeEnrollment(enrollmentId) {
    const { notification, ...result } = await sequelize.transaction(async transaction => {
        const enrollment = await lockEnrollment(enrollmentId, transaction);
        const program = await Program.findByPk(enrollment.programId, { transaction });

        if (!program) throw ApiError.notFound("Программа не найдена");

        return complete(enrollment, program, transaction);
    });

    notifyCompletion(notification);
    return result;
}

module.exports = {
    completeEnrollment,
    ensureCertificate,
    lockEnrollment,
    notifyCompletion,
    recalculateEnrollmentProgress,
};
