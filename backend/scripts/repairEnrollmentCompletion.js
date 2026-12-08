require("dotenv").config();

const sequelize = require("../db");
const {
    lockEnrollment,
    recalculateEnrollmentProgress,
} = require("../services/enrollment/enrollmentCompletion.service");

async function main() {
    const enrollmentId = Number(process.argv[2]);
    if (process.argv.length !== 4 || process.argv[3] !== "--apply"
        || !Number.isSafeInteger(enrollmentId) || enrollmentId <= 0) {
        throw new Error("Usage: node scripts/repairEnrollmentCompletion.js <enrollmentId> --apply");
    }

    const result = await sequelize.transaction(async transaction => {
        const enrollment = await lockEnrollment(enrollmentId, transaction);
        return recalculateEnrollmentProgress(enrollment, transaction);
    });

    console.log({
        enrollmentId,
        status: result.enrollment.status,
        percent: result.enrollment.progress_percent,
        certificateId: result.certificate?.id ?? null,
    });
}

main()
    .catch(error => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => sequelize.close());
