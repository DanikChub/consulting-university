const sequelize = require("../../db");
const ApiError = require("../../error/ApiError");
const {
    Test, Question, Answer, Punct, Theme, TestAttempt, TestAttemptAnswer, UserContentProgress,
} = require("../../models/models");
const {
    lockEnrollment, recalculateEnrollmentProgress, notifyCompletion,
} = require("./enrollmentCompletion.service");

module.exports = async function submitTestAttempt({ testId, enrollmentId, userId, answers }) {
    const test = await Test.findByPk(testId, {
        include: [
            {
                model: Question,
                as: 'questions',
                include: [Answer],
            },
            {
                model: Question,
                as: 'finalQuestions',
                include: [Answer],
            }
        ]
    });

    if (!test) {
        throw ApiError.notFound("Тест недоступен");
    }

    const questions = test.questions?.length
        ? test.questions
        : test.finalQuestions || [];

    if (!questions.length) {
        throw ApiError.badRequest("В тесте нет вопросов");
    }

    const { notification, ...result } = await sequelize.transaction(async transaction => {
        const enrollment = await lockEnrollment(enrollmentId, transaction);
        if (enrollment.userId !== userId || !["active", "completed"].includes(enrollment.status)) {
            throw ApiError.forbidden("Нет доступа к тестированию");
        }

        const punct = test.punctId && await Punct.findByPk(test.punctId, { transaction });
        const theme = punct && await Theme.findByPk(punct.themeId, { transaction });
        const testProgramId = test.programId ?? theme?.programId;
        if (testProgramId !== enrollment.programId) {
            throw ApiError.forbidden("Тест не относится к программе зачисления");
        }

        const lastAttempt = await TestAttempt.max("attempt_number", {
            where: { enrollmentId, testId },
            transaction,
        });
        const attempt = await TestAttempt.create({
            enrollmentId,
            testId,
            attempt_number: (lastAttempt ?? 0) + 1,
            started_at: new Date(),
        }, { transaction });

        let correctCount = 0;
        for (const question of questions) {
            const userAnswer = answers.find(answer => answer.questionId === question.id);
            const correctAnswers = question.answers
                .filter(answer => answer.is_correct)
                .map(answer => answer.id)
                .sort((a, b) => a - b);
            const selected = [...(userAnswer?.selected_answer_ids || [])].sort((a, b) => a - b);
            const isCorrect = JSON.stringify(correctAnswers) === JSON.stringify(selected);

            if (isCorrect) correctCount++;

            await TestAttemptAnswer.create({
                testAttemptId: attempt.id,
                questionId: question.id,
                selected_answers: selected,
                is_correct: isCorrect,
            }, { transaction });
        }

        const score = Math.round(correctCount / questions.length * 100);
        const passed = score >= 70;
        await attempt.update({ score, passed, finished_at: new Date() }, { transaction });

        const where = { enrollmentId, contentType: "test", contentId: testId };
        const progress = await UserContentProgress.findOne({ where, transaction });
        const values = {
            status: passed ? "completed" : "failed",
            score,
            completedAt: passed ? new Date() : null,
        };

        if (!progress) {
            await UserContentProgress.create({ ...where, ...values }, { transaction });
        } else if (score > (progress.score ?? 0) || (passed && progress.status !== "completed")) {
            await progress.update(values, { transaction });
        }

        const completion = await recalculateEnrollmentProgress(enrollment, transaction);
        return {
            attemptId: attempt.id,
            score,
            status: attempt.status,
            enrollment: {
                id: enrollment.id,
                status: enrollment.status,
                progress_percent: enrollment.progress_percent,
            },
            notification: completion.notification,
        };
    });

    notifyCompletion(notification);
    return result;
};
