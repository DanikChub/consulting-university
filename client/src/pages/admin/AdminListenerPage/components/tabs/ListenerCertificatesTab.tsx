import React, { useContext, useEffect, useState } from "react";
import { Context } from "../../../../../index";
import type { User } from "../../../../../entities/user/model/type";
import type { ProgramWithStats } from "../../../../../features/listener-profile/model/types";
import type {Certificate, CertificateStatus} from "../../../../../entities/certificate/model/type";
import {useModals} from "../../../../../hooks/useModals";
import {createCertificate, getCertificatesByUserId} from "../../../../../entities/certificate/api/certificate.api";
import { HiOutlineCog } from "react-icons/hi";


function dateToString(date?: string | null) {
    if (!date) return "-";
    return new Date(date).toLocaleDateString("ru-RU");
}

const statusLabels: Record<CertificateStatus, string> = {
    waiting_issue_date: "Ожидает даты выдачи",
    pending_contact: "Ожидает связи",
    contacted: "Связались",
    waiting_delivery: "Готов к отправке",
    shipped: "Отправлен",
    picked_up: "Забран",
    delivered: "Доставлен",
};

const statusColors: Record<CertificateStatus, string> = {
    waiting_issue_date: "bg-red-100 text-red-700",
    pending_contact: "bg-yellow-100 text-yellow-700",
    contacted: "bg-blue-100 text-blue-700",
    waiting_delivery: "bg-purple-100 text-purple-700",
    shipped: "bg-indigo-100 text-indigo-700",
    picked_up: "bg-gray-200 text-gray-700",
    delivered: "bg-green-100 text-green-700",
};

interface ListenerCertificatesTabProps {
    listener: User;
    programs: ProgramWithStats[];
}

const ListenerCertificatesTab: React.FC<ListenerCertificatesTabProps> = ({ listener, programs }) => {
    const { user } = useContext(Context);
    const canIssue = user.user.role === "ADMIN";
    const userId = listener.id;
    const [certificates, setCertificates] = useState<Certificate[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [issueError, setIssueError] = useState("");
    const [issuingId, setIssuingId] = useState<number | null>(null);
    const { openModal } = useModals();

    const loadCertificates = async () => {
        setLoading(true);
        setLoadError("");
        try {
            setCertificates(await getCertificatesByUserId(userId));
        } catch (error: any) {
            setLoadError(error?.response?.data?.message || "Ошибка загрузки дипломов");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadCertificates();
    }, [userId]);

    const existingEnrollmentIds = new Set(certificates.map(certificate => certificate.enrollmentId));
    const programsWithoutDiploma = programs.filter(program =>
        program.status === "completed" && !existingEnrollmentIds.has(program.enrollmentId)
    );

    const issueDiploma = async (program: ProgramWithStats) => {
        if (issuingId !== null) return;

        setIssuingId(program.enrollmentId);
        setIssueError("");
        try {
            const certificate = await createCertificate(program.enrollmentId);
            setCertificates(current => [
                {
                    ...certificate,
                    enrollment: { id: program.enrollmentId, user: listener, program: program.fullProgram },
                },
                ...current.filter(item => item.enrollmentId !== program.enrollmentId),
            ]);
        } catch (error: any) {
            setIssueError(error?.response?.data?.message || "Не удалось выдать диплом");
        } finally {
            setIssuingId(null);
        }
    };

    return (
        <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-md">
            <h2 className="text-left text-lg font-semibold text-gray-800">
                Дипломы
            </h2>

            <p className="mt-2 text-sm text-gray-500">
                Управление дипломами слушателя: адрес, отправка, трек-номер и доставка.
            </p>

            <div className="mt-6">
                {loading ? (
                    <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center text-sm text-gray-400">
                        Загрузка дипломов...
                    </div>
                ) : loadError ? (
                    <div role="alert" className="text-sm text-red-700">
                        {loadError}{" "}
                        <button type="button" className="underline" onClick={loadCertificates}>Повторить</button>
                    </div>
                ) : certificates.length === 0 && (!canIssue || programsWithoutDiploma.length === 0) ? (
                    <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center text-sm text-gray-400">
                        Пока у слушателя нет дипломов для обработки.
                    </div>
                ) : (
                    <div className="space-y-3">
                        {canIssue && programsWithoutDiploma.map(program => (
                            <div
                                key={program.enrollmentId}
                                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-gray-50 px-5 py-4"
                            >
                                <div>
                                    <div className="font-medium text-gray-800">
                                        {program.fullProgram.short_title || program.title || program.fullProgram.title}
                                    </div>
                                    <div className="text-sm text-gray-500">Программа завершена, диплом отсутствует</div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => issueDiploma(program)}
                                    disabled={issuingId !== null}
                                    className="rounded-lg bg-blue-500 px-4 py-2 text-sm text-white hover:bg-blue-600 disabled:opacity-50"
                                >
                                    {issuingId === program.enrollmentId ? "Создаём диплом…" : "Выдать диплом"}
                                </button>
                            </div>
                        ))}

                        {issueError && <p role="alert" className="text-sm text-red-700">{issueError}</p>}

                        {certificates.map((cert) => {
                            const program = cert.enrollment?.program;

                            return (
                                <div
                                    key={cert.id}
                                    className="grid grid-cols-[2fr_2fr_1fr_1fr] gap-4 items-center rounded-2xl border border-gray-100 bg-gray-50 px-5 py-4"
                                >
                                    <div>
                                        <div className="text-sm text-gray-400">
                                            Номер диплома
                                        </div>
                                        <div className="font-medium text-gray-800">
                                            {cert.certificate_number}
                                        </div>
                                    </div>

                                    <div>
                                        <div className="text-sm text-gray-400">
                                            Программа
                                        </div>
                                        <div className="font-medium text-gray-800">
                                            {program?.short_title || program?.title || "-"}
                                        </div>
                                    </div>

                                    <div>
                                        <div className="text-sm text-gray-400">
                                            Дата выдачи
                                        </div>
                                        <div className="font-medium text-gray-800">
                                            {dateToString(cert.issued_at)}
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-end gap-3">
                                        <span
                                            className={`px-3 py-1 rounded-full text-xs font-semibold ${statusColors[cert.status]}`}
                                        >
                                            {statusLabels[cert.status]}
                                        </span>

                                        <div className="flex items-center gap-2">
                                            <button
                                                onClick={async () => {
                                                    const result = await openModal(
                                                        "certificateDelivery",
                                                        { certificate: cert }
                                                    );

                                                    if (result === "updated") {
                                                        loadCertificates();
                                                    }
                                                }}
                                                className="text-xs px-3 py-1 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition"
                                            >
                                                Управление
                                            </button>

                                            <button
                                                onClick={async () => {
                                                    const result = await openModal(
                                                        "editCertificate",
                                                        { certificate: cert }
                                                    );

                                                    if (result === "updated") {
                                                        loadCertificates();
                                                    }
                                                }}
                                                className="text-xs px-3 py-1 bg-blue-400 text-white rounded-lg hover:bg-blue-600 transition-all"
                                                title="Редактировать диплом"
                                            >
                                                <HiOutlineCog size={18} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};

export default ListenerCertificatesTab;