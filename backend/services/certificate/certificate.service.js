const { Certificate, Enrollment, User, Program } = require("../../models/models");
const sequelize = require("../../db");
const ApiError = require("../../error/ApiError");
const { lockEnrollment, ensureCertificate } = require("../enrollment/enrollmentCompletion.service");
const { sendDiplomaTrackingEmail } = require("../mail.service");

class CertificateService {
    getInclude() {
        return [
            {
                model: Enrollment,
                include: [User, Program]
            }
        ];
    }

    async createCertificate(enrollmentId) {
        return sequelize.transaction(async transaction => {
            const enrollment = await lockEnrollment(enrollmentId, transaction);
            if (enrollment.status !== "completed") {
                throw ApiError.conflict("Диплом можно выдать только после завершения программы");
            }

            const program = await Program.findByPk(enrollment.programId, { transaction });

            if (!program) throw ApiError.notFound("Программа не найдена");

            return ensureCertificate(enrollment, program, transaction, "waiting_issue_date");
        });
    }

    async getAllCertificates(status) {
        const where = {};

        if (status) {
            where.status = status;
        }

        return Certificate.findAll({
            where,
            include: [
                {
                    model: Enrollment,
                    required: true,
                    include: [
                        {
                            model: User,
                            where: {
                                is_delete: false
                            },
                            required: true
                        },
                        Program
                    ]
                }
            ],
            order: [["createdAt", "DESC"]]
        });
    }

    async getOneCertificate(id) {
        const certificate = await Certificate.findByPk(id, {
            include: this.getInclude()
        });

        if (!certificate) {
            const error = new Error('Certificate not found');
            error.status = 404;
            throw error;
        }

        return certificate;
    }

    async getCertificateOrFail(id) {
        const certificate = await Certificate.findByPk(id);

        if (!certificate) {
            const error = new Error('Certificate not found');
            error.status = 404;
            throw error;
        }

        return certificate;
    }

    async updateStatus(id, status) {
        const certificate = await this.getCertificateOrFail(id);

        certificate.status = status;
        await certificate.save();

        return certificate;
    }

    async setDeliveryPost(id, address) {
        const certificate = await this.getCertificateOrFail(id);

        certificate.delivery_type = 'post';
        certificate.address = address;
        certificate.status = 'waiting_delivery';

        await certificate.save();

        return certificate;
    }

    async setPickup(id) {
        const certificate = await this.getCertificateOrFail(id);

        certificate.delivery_type = 'pickup';
        certificate.status = 'waiting_delivery';

        await certificate.save();

        return certificate;
    }

    async markShipped(id, tracking_number) {
        const certificate = await this.getCertificateOrFail(id);

        certificate.status = "shipped";
        certificate.tracking_number = tracking_number;

        await certificate.save();


        try {
            const certificateWithUser = await Certificate.findByPk(id, {
                include: [
                    {
                        model: Enrollment,
                        include: [
                            {
                                model: User,
                                attributes: [
                                    "id",
                                    "email",
                                    "name", // подставь реальные поля

                                ],
                            },
                        ],
                    },
                ],
            });

            console.log(certificateWithUser);

            const user = certificateWithUser?.enrollment?.user;

            if (!user) {
                throw new Error(
                    `Не найден пользователь для сертификата ${id}`,
                );
            }

            if (!user.email) {
                throw new Error(
                    `У пользователя ${user.id} не указан email`,
                );
            }


            const emailResult = await sendDiplomaTrackingEmail(
                user.email,
                user.name,
                tracking_number,
            );

            if (!emailResult.success) {
                console.error(
                    `Сертификат ${id} отмечен отправленным, но письмо не отправлено:`,
                    emailResult.error,
                );
            }
        } catch (error) {
            console.log(error)
        }


        return certificate;
    }

    async markDelivered(id) {
        const certificate = await this.getCertificateOrFail(id);

        certificate.status = 'delivered';

        await certificate.save();

        return certificate;
    }

    async deleteCertificate(id) {
        const certificate = await this.getCertificateOrFail(id);

        await certificate.destroy();

        return { message: 'Certificate deleted' };
    }

    async setIssued(id, issued_at) {
        const certificate = await this.getCertificateOrFail(id);

        if (!issued_at) {
            const error = new Error("Issued date is required");
            error.status = 400;
            throw error;
        }

        certificate.issued_at = issued_at;
        certificate.status = "pending_contact";

        await certificate.save();

        return certificate;
    }

    async updateCertificate(id, data) {
        const certificate = await this.getCertificateOrFail(id);

        const {
            status,
            delivery_type,
            address,
            tracking_number,
            issued_at,
            certificate_number
        } = data;

        if (status !== undefined) certificate.status = status;
        if (delivery_type !== undefined) certificate.delivery_type = delivery_type;
        if (address !== undefined) certificate.address = address;
        if (tracking_number !== undefined) certificate.tracking_number = tracking_number;
        if (issued_at !== undefined) certificate.issued_at = issued_at;
        if (certificate_number !== undefined) certificate.certificate_number = certificate_number;


        await certificate.save();

        return this.getOneCertificate(id);
    }

    async getCertificatesByUserId(userId) {
        console.log('второе')
        return Certificate.findAll({
            include: [
                {
                    model: Enrollment,
                    where: { userId },
                    include: [User, Program]
                }
            ],
            order: [['createdAt', 'DESC']]
        });
    }
}

module.exports = new CertificateService();