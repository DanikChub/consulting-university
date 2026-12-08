"use strict";

const indexName = "certificates_enrollment_id_unique";

module.exports = {
    async up(queryInterface) {
        await queryInterface.addIndex("certificates", ["enrollmentId"], {
            name: indexName,
            unique: true,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeIndex("certificates", indexName);
    },
};
