import React, {useContext, useEffect, useRef, useState} from "react"
import {useNavigate, useParams} from "react-router-dom"
import { Document, Page, pdfjs } from "react-pdf"
import "react-pdf/dist/esm/Page/AnnotationLayer.css"
import {getFile} from "../../../entities/file/api/file.api";
import UserContainer from "../../../components/ui/UserContainer";
import {FiCheck} from "react-icons/fi";
import {getContentProgress, updateProgress} from "../../../entities/progress/api/progress.api";
import {Context} from "../../../index";
import ButtonBack from "../../../shared/ui/buttons/ButtonBack";
import {downloadFile} from "../../../shared/lib/download/downloadFile";

// Используем CDN воркер — гарантировано работает
pdfjs.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.js`

interface FileDto {
    id: number
    original_name: string
    stored_name: string
    type: string
}

const PdfLoader = () => (
    <div role="status" className="min-h-[360px] flex flex-col items-center justify-center gap-4 text-gray-500">
        <div aria-hidden="true" className="w-12 h-12 rounded-full border-4 border-blue-100 border-t-blue-500 animate-spin" />
        <span>Загружаем документ...</span>
    </div>
)

const PdfPage = () => {
    const { id } = useParams()

    const [file, setFile] = useState<FileDto | null>(null)
    const [numPages, setNumPages] = useState(0)
    const [pageNumber, setPageNumber] = useState(1)
    const [error, setError] = useState<string | null>(null)
    const [pageReady, setPageReady] = useState(false)
    const [containerWidth, setContainerWidth] = useState(0)
    const viewerRef = useRef<HTMLDivElement>(null)
    const userContext = useContext(Context);
    const navigate = useNavigate()
    const [isCompleted, setIsCompleted] = useState(false)

    const completedRef = useRef(false)


    useEffect(() => {
        let cancelled = false
        setFile(null)
        setNumPages(0)
        setPageNumber(1)
        setPageReady(false)
        setError(null)
        setIsCompleted(false)
        completedRef.current = false
        if (!id) {
            setError("Документ не найден.")
            return
        }

        const fetchFile = async () => {
            try {
                const data = await getFile(id)
                if (cancelled) return
                setFile(data)

                try {
                    const enrollmentId = userContext.user.enrollmentId

                    // Проверяем существующий прогресс
                    const existing = await getContentProgress(
                        data.id,
                        "file",
                        enrollmentId
                    )

                    if (cancelled) return
                    if (!existing.exists) {
                        await updateProgress({
                            enrollmentId,
                            contentType: "file",
                            contentId: data.id,
                            status: "in_progress"
                        })
                    } else {
                        if (existing.progress.status === "completed") {
                            setIsCompleted(true)
                            completedRef.current = true
                        }
                    }

                } catch (progressError) {
                    console.error("Ошибка загрузки прогресса:", progressError)
                }
                if (cancelled) return
                window.scrollTo({ top: 0, left: 0, behavior: "auto" })
            } catch (e) {
                if (cancelled) return
                console.error("Ошибка загрузки файла:", e)
                setError("Не удалось загрузить документ. Попробуйте обновить страницу.")
            }
        }

        fetchFile()
        return () => { cancelled = true }
    }, [id])

    useEffect(() => {
        const container = viewerRef.current
        if (!container) return
        let previousWidth = 0
        const observer = new ResizeObserver(([entry]) => {
            const width = Math.floor(entry.contentRect.width)
            if (previousWidth === width) return
            previousWidth = width
            setPageReady(false)
            setContainerWidth(width)
        })
        observer.observe(container)
        return () => observer.disconnect()
    }, [file])

    const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
        setNumPages(numPages)
    }

    useEffect(() => {
        if (!file || !numPages) return
        if (completedRef.current) return

        if (pageNumber === numPages) {
            const markCompleted = async () => {
                try {
                    completedRef.current = true // ставим ДО await

                    const enrollmentId = userContext.user.enrollmentId

                    await updateProgress({
                        enrollmentId,
                        contentType: "file",
                        contentId: file.id,
                        status: "completed"
                    })

                    setIsCompleted(true)
                } catch (e) {
                    completedRef.current = false
                    console.error("Ошибка обновления прогресса:", e)
                }
            }

            markCompleted()
        }
    }, [pageNumber, numPages, file])


    const handleDownload = (url: string, filename: string) => {
        downloadFile({url: url, filename: filename})
        const markCompleted = async () => {
            try {
                completedRef.current = true // ставим ДО await

                const enrollmentId = userContext.user.enrollmentId

                await updateProgress({
                    enrollmentId,
                    contentType: "file",
                    contentId: file.id,
                    status: "completed"
                })

                setIsCompleted(true)
            } catch (e) {
                completedRef.current = false
                console.error("Ошибка обновления прогресса:", e)
            }
        }

        markCompleted()
    }

    if (!file) return (
        <UserContainer loading={true}>
            <ButtonBack />
            {error ? <div role="alert" className="py-12 text-center text-gray-600">{error}</div> : <PdfLoader />}
        </UserContainer>
    )

    const fileUrl = `${process.env.REACT_APP_API_URL}/${file.stored_name}`

    const progressPercent = numPages > 0 ? Math.round((pageNumber / numPages) * 100) : 0
    return (
        <UserContainer isLeftPanel={true} loading={true}>
            <ButtonBack/>
            <div className="min-h-[787px] flex flex-col items-center py-8">
                <div className="bg-white shadow-2xl rounded-2xl py-6 px-3 sm:px-6 w-full min-w-0 flex flex-col items-center">

                    {/* Заголовок документа */}
                    <div className="w-full flex flex-col md:flex-row md:justify-between md:items-center mb-4">
                        <h1 className="text-2xl font-semibold text-gray-800 break-words min-w-0 mb-3 md:mb-0 flex items-center">
                            {file.original_name}{isCompleted&&<FiCheck className="text-green-500 ml-4"/>}
                        </h1>

                        <div
                            onClick={() => handleDownload(fileUrl, file.original_name)}
                            className="px-5 py-2 bg-blue-500 text-white rounded-lg hover:bg-green-600 transition cursor-pointer"
                        >
                            Скачать PDF
                        </div>
                    </div>

                    {/* Прогресс бар */}
                    {pageReady && !error && <>
                    <div className="w-full bg-gray-200 h-3 rounded-full mb-6 overflow-hidden">
                        <div
                            className={`h-3 rounded-full transition-all duration-500 ${
                                isCompleted
                                    ? "bg-gradient-to-r from-green-400 to-green-600"
                                    : "bg-gradient-to-r from-blue-400 to-blue-600"
                            }`}
                            style={{width: `${progressPercent}%`}}
                        />
                    </div>

                    {/* Навигация */}
                    <div className="flex flex-wrap gap-3 justify-between items-center w-full mb-6">
                        <button
                            disabled={pageNumber <= 1}
                            onClick={() => { setPageReady(false); setPageNumber(p => p - 1) }}
                            className="px-5 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition"
                        >
                            ← Назад
                        </button>

                        <span className="text-sm text-gray-700 font-medium">
            Страница {pageNumber} из {numPages} ({progressPercent}%)
          </span>

                        <button
                            disabled={pageNumber >= numPages}
                            onClick={() => { setPageReady(false); setPageNumber(p => p + 1) }}
                            className="px-5 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition"
                        >
                            Вперед →
                        </button>
                    </div>

                    </>}

                    {/* Размер страницы определяется доступной шириной, включая изменение окна. */}
                    <div ref={viewerRef} className="relative w-full min-w-0 min-h-[360px] overflow-hidden rounded-xl" aria-busy={!pageReady && !error}>
                        {error ? (
                            <div role="alert" className="py-12 text-center text-gray-600">{error}</div>
                        ) : containerWidth > 0 && (
                            <>
                                {!pageReady && <div className="absolute inset-0 flex items-center justify-center"><PdfLoader /></div>}
                                <Document
                                    key={fileUrl}
                                    file={fileUrl}
                                    onLoadSuccess={onDocumentLoadSuccess}
                                    onLoadError={() => setError("Не удалось открыть PDF. Попробуйте скачать файл или обновить страницу.")}
                                    onSourceError={() => setError("Не удалось получить PDF. Попробуйте скачать файл или обновить страницу.")}
                                    loading={null}
                                    className={`flex justify-center ${pageReady ? "" : "invisible"}`}
                                >
                                    <Page
                                        key={`${pageNumber}-${containerWidth}`}
                                        pageNumber={pageNumber}
                                        width={Math.min(1200, containerWidth)}
                                        loading={null}
                                        onRenderSuccess={() => setPageReady(true)}
                                        onLoadError={() => setError("Не удалось загрузить страницу PDF. Попробуйте скачать файл.")}
                                        onRenderError={() => setError("Не удалось отобразить страницу PDF. Попробуйте скачать файл.")}
                                    />
                                </Document>
                            </>
                        )}
                    </div>

                </div>
            </div>
            <button
                className="mt-4 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-lg font-medium"
                onClick={() => navigate(-1)}
            >
                Назад
            </button>
        </UserContainer>

    )
}

export default PdfPage
