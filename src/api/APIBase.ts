import axios, { AxiosRequestConfig, AxiosResponse, HttpStatusCode } from "axios"

import { useSessionState } from "../core/session/SessionState"

export abstract class APIBase {
	rootPath: string = import.meta.env.VITE_BACKEND_API_ROOT
	subPath: string = ""

	constructor(subPath: string) {
		this.subPath = subPath
	}

	private authHeaders(): Record<string, string> {
		const token = useSessionState.getState().accessToken
		return token ? { Authorization: `Bearer ${token}` } : {}
	}

	private async handleUnauthorized(retry: () => Promise<AxiosResponse>): Promise<AxiosResponse> {
		const session = useSessionState.getState()
		const refreshToken = session.refreshToken

		if (refreshToken) {
			let newToken: string | undefined
			try {
				const refreshResp = await axios.post(`${this.rootPath}/auth/token/refresh/`, {
					refresh: refreshToken,
				})
				newToken = refreshResp.data.access
			} catch (err) {
				// Only a rejected refresh token (400/401) means logged out. Network blips and
				// server errors keep the session, so the unattended dashboard TV survives them.
				const status = (err as { response?: { status?: number } }).response?.status
				if (status !== 400 && status !== 401) {
					return Promise.reject(err)
				}
			}
			if (newToken) {
				session.updateAccessToken(newToken)
				return retry()
			}
		}

		// Only wipe the session if it hasn't been replaced by a new login while
		// we were waiting for the async refresh request to complete.
		if (useSessionState.getState().refreshToken === refreshToken) {
			session.endSession()
		}
		return Promise.reject(new Error("Session expired"))
	}

	async deleteRecord<T>(id: number) {
		const path = [this.rootPath, this.subPath, id, ""].join("/")
		return this.deleteResp<T>(path)
	}

	async deleteResp<T>(path: string): Promise<HttpStatusCode> {
		const { status, data } = await axios
			.delete<T>(path, {
				headers: { "Content-Type": "application/json", ...this.authHeaders() },
			})
			.catch(async (err) => {
				if (err.response?.status === 401) {
					return this.handleUnauthorized(() => this.deleteResp<T>(path) as unknown as Promise<AxiosResponse>)
				}
				return err.response
			})
		void data
		return status
	}

	async buildAndGetBlob<P extends Record<string, string | number | boolean> = {}>(
		commandName: string,
		params?: P
	): Promise<Blob> {
		const path = this.buildCommandPath(commandName, params)
		const response = await this.getResp<Blob>(path, {
			responseType: "blob",
		})
		return response.data
	}

	async buildAndGetData<T, P extends Record<string, string | number | boolean> = {}>(
		commandName: string,
		params?: P
	): Promise<T> {
		const path = this.buildCommandPath(commandName, params)
		return (await this.getResp<T>(path)).data
	}

	async buildAndGetFullResponse<T, P extends Record<string, string | number | boolean> = {}>(
		commandName: string,
		params?: P
	): Promise<AxiosResponse<T>> {
		const path = this.buildCommandPath(commandName, params)
		return this.getResp<T>(path)
	}

	async getResp<T>(path: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
		const doRequest = () =>
			axios
				.get<T>(path, {
					headers: { "Content-Type": "application/json", ...this.authHeaders() },
					...config,
				})
				.then((res) => res)
				.catch(async (err) => {
					if (err.response?.status === 401) {
						return this.handleUnauthorized(doRequest)
					}
					return err.response
				})
		return doRequest()
	}

	async buildAndPost<P extends object>(commandName: string, data: P): Promise<AxiosResponse> {
		const path = this.buildCommandPath(commandName)
		return this.postResp<P>(path, data)
	}

	async postResp<P extends object>(path: string, data: P): Promise<AxiosResponse> {
		const doRequest = () =>
			axios
				.post(path, data, {
					headers: { ...this.authHeaders() },
				})
				.then((res) => res)
				.catch(async (err) => {
					if (err.response?.status === 401) {
						return this.handleUnauthorized(doRequest)
					}
					return err
				})
		return doRequest()
	}

	async buildAndPostFormData<T>(commandName: string, data: FormData): Promise<T> {
		const path = this.buildCommandPath(commandName)
		return (await this.postFormDataResp<T>(path, data)).data
	}

	async postFormDataResp<T>(path: string, data: FormData): Promise<AxiosResponse<T>> {
		const doRequest = () =>
			axios
				.post(path, data, {
					headers: {
						"Content-Type": "multipart/form-data",
						...this.authHeaders(),
					},
				})
				.then((res) => res)
				.catch(async (err) => {
					if (err.response?.status === 401) {
						return this.handleUnauthorized(doRequest)
					}
					return err
				})
		return doRequest()
	}

	buildCommandPath<P extends { [key: string]: string | number | boolean }>(command: string, params?: P): string {
		let urlParams

		if (params) {
			const searchParams = new URLSearchParams(window.location.search)
			for (const [key, value] of Object.entries(params)) {
				searchParams.set(key, value.toString())
			}
			urlParams = "?" + searchParams.toString()
		}

		return [this.rootPath, this.subPath, command, ""].join("/") + (urlParams ?? "")
	}

	// DEPRECATED; use above functions instead
	get(path: string) {
		return axios
			.get(path, {
				headers: {
					"Content-Type": "application/json",
					...this.authHeaders(),
				},
			})
			.then((res) => res)
			.catch((err) => err)
	}

	getSingleItem(id: number) {
		const path = [this.rootPath, this.subPath, id, ""].join("/")
		return this.get(path)
	}

	post(path: string, data: {}) {
		return axios
			.post(path, data, {
				headers: { ...this.authHeaders() },
			})
			.then((res) => res)
			.catch((err) => err)
	}
}
